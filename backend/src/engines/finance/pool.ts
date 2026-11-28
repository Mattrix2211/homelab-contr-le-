// One isolated Actual Budget worker process per space (see /finance-worker).
// The worker receives no secrets and no user identity; authorization is done
// by the routes before calling `call`.

import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { env } from "../../config/env.js";

export interface FinanceEngine {
  call<T = any>(spaceId: string, op: string, params?: unknown): Promise<T>;
  /** stops one space's worker (used before moving/archiving its data directory) */
  stop(spaceId: string): Promise<void>;
  /** stops every worker and holds new calls until the returned release() is invoked (consistent backups) */
  pause(): Promise<() => void>;
  shutdown(): Promise<void>;
}

interface Handle {
  child: ChildProcess;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>;
  next: number;
  lastUsed: number;
  chain: Promise<unknown>;
}

const SPACE_ID = /^[0-9a-f-]{36}$/;
const CALL_TIMEOUT_MS = 30_000;
const IDLE_MS = 10 * 60_000;

function workerEntry(): string {
  return process.env.FINANCE_WORKER_PATH ?? resolve(process.cwd(), env.nodeEnv === "production" ? "finance-worker/dist/index.js" : "../finance-worker/dist/index.js");
}

export function createFinancePool(opts: { dataRoot?: string; entry?: string } = {}): FinanceEngine {
  const handles = new Map<string, Handle>();
  let gate: Promise<void> | null = null;
  const stopHandle = (id: string) => {
    const h = handles.get(id);
    if (!h) return Promise.resolve();
    handles.delete(id);
    return new Promise<void>((r) => { h.child.once("exit", () => r()); h.child.disconnect(); });
  };
  const root = opts.dataRoot ?? join(dirname(env.dbPath), "finance");

  function spawn(spaceId: string): Handle {
    const dir = join(root, spaceId);
    mkdirSync(dir, { recursive: true });
    const child = fork(opts.entry ?? workerEntry(), [], {
      // minimal environment: no JWT secret, no integration credentials
      env: { PATH: process.env.PATH, HOME: dir, NODE_ENV: env.nodeEnv, FINANCE_DATA_DIR: dir },
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const h: Handle = { child, pending: new Map(), next: 1, lastUsed: Date.now(), chain: Promise.resolve() };
    child.on("message", (m: { id: number; ok: boolean; result?: unknown; error?: string }) => {
      const p = h.pending.get(m.id);
      if (!p) return;
      clearTimeout(p.timer);
      h.pending.delete(m.id);
      m.ok ? p.resolve(m.result) : p.reject(new Error(m.error ?? "worker_error"));
    });
    child.on("exit", () => {
      for (const p of h.pending.values()) { clearTimeout(p.timer); p.reject(new Error("worker_exited")); }
      if (handles.get(spaceId) === h) handles.delete(spaceId);
    });
    return h;
  }

  const reaper = setInterval(() => {
    for (const [id, h] of handles) if (Date.now() - h.lastUsed > IDLE_MS && h.pending.size === 0) { h.child.disconnect(); handles.delete(id); }
  }, 60_000);
  reaper.unref();

  function callNow(spaceId: string, op: string, params?: unknown): Promise<any> {
    const h = handles.get(spaceId) ?? spawn(spaceId);
    handles.set(spaceId, h);
    h.lastUsed = Date.now();
    // Calls to one engine are serialized: the SDK is not re-entrant.
    const run = () =>
      new Promise<any>((resolveCall, rejectCall) => {
        const id = h.next++;
        const timer = setTimeout(() => {
          h.pending.delete(id);
          rejectCall(new Error("worker_timeout"));
          h.child.kill("SIGKILL"); // a stuck engine is restarted on next use
        }, CALL_TIMEOUT_MS);
        h.pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
        h.child.send({ id, op, params });
      });
    const result = h.chain.then(run, run);
    h.chain = result.catch(() => undefined);
    return result;
  }

  return {
    async call(spaceId, op, params) {
      if (!SPACE_ID.test(spaceId)) throw new Error("invalid_space");
      while (gate) await gate; // a backup/restore is in progress
      return callNow(spaceId, op, params);
    },
    async stop(spaceId) {
      await stopHandle(spaceId);
    },
    async pause() {
      let release!: () => void;
      const mine = new Promise<void>((r) => {
        release = () => {
          if (gate === mine) gate = null;
          r();
        };
      });
      gate = mine;
      await Promise.all([...handles.keys()].map(stopHandle));
      return release;
    },
    async shutdown() {
      clearInterval(reaper);
      await Promise.all([...handles.keys()].map(stopHandle));
    },
  };
}

let shared: FinanceEngine | null = null;
export function financeEngine(): FinanceEngine {
  shared ??= createFinancePool();
  return shared;
}
export function setFinanceEngineForTests(e: FinanceEngine | null) {
  shared = e;
}
