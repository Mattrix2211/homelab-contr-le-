// Who is Squale, from the point of view of the Docker inventory?  Used by protection.ts so that Squale never offers (nor accepts) an action
// that would interrupt itself or what it needs.  Nothing here is tied to a container name: it combines independent signals, and when none of
// them identifies Squale with certainty the callers fall back to a CONSERVATIVE behaviour (interrupting actions refused, with an explanation).
import fs from "node:fs";
import os from "node:os";

export interface SelfSignals {
  hostname: string;
  /** 64-hex container id read from /proc (independent of the hostname) */
  cgroupId?: string;
  /** explicit operator setting: container name or id (prefix) */
  explicitName?: string;
  /** explicit operator setting: Compose project that is Squale's */
  explicitStack?: string;
  /** whether this process runs inside a container at all (nothing to protect itself from when it does not) */
  inContainer: boolean;
}
export type IdentityStatus =
  | "identified"        // the backend's own container was matched in the inventory
  | "stack"             // not matched directly, but a Squale group (labels / agent / explicit stack) is known: the whole group is protected
  | "unknown"           // inside a container, nothing identifies Squale: conservative mode
  | "no_inventory"      // the Docker inventory is not available yet / agent unreachable: conservative mode
  | "not_containerised"; // dev / bare process: no self container exists

export interface SelfIdentity {
  status: IdentityStatus;
  /** container names that ARE Squale (backend, agent, labelled services) */
  names: string[];
  /** Compose projects whose containers all belong to Squale */
  stacks: string[];
  /** how it was recognised (diagnostic, shown to administrators) */
  signals: string[];
}

export interface InvContainer { id: string; name: string; stack?: string; squaleRole?: string; self?: boolean; networks?: string[]; image?: string; composeService?: string }
const SHARED_NETWORKS = new Set(["bridge", "host", "none"]);

let override: Partial<SelfSignals> | null = null;
/** tests only */
export function setSelfSignalsForTests(s: Partial<SelfSignals> | null) { override = s; }

/** Own container id: ONLY from the engine's own per-container mounts (…/containers/<id>/hostname|hosts|resolv.conf) or the cgroup path of this process — the first match, never any 64-hex string. */
export function idFromProcText(mountinfo: string | null, cgroup: string | null): string | undefined {
  const m = mountinfo?.match(/\/containers\/([0-9a-f]{64})\/(?:hostname|hosts|resolv\.conf)/);
  if (m) return m[1];
  const c = cgroup?.match(/(?:docker[-/]|cri-containerd-|libpod-|crio-)([0-9a-f]{64})/);
  return c?.[1];
}
function readIdFromProc(): string | undefined {
  const read = (f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  return idFromProcText(read("/proc/self/mountinfo"), read("/proc/self/cgroup"));
}
function detectContainer(): boolean {
  const flag = (process.env.SQUALE_IN_CONTAINER ?? "").toLowerCase();
  if (flag === "true" || flag === "1") return true;
  if (flag === "false" || flag === "0") return false;
  try { if (fs.existsSync("/.dockerenv")) return true; } catch { /* ignore */ }
  try { if (/docker|containerd|kubepods|libpod/.test(fs.readFileSync("/proc/1/cgroup", "utf8"))) return true; } catch { /* ignore */ }
  return false;
}
export function selfSignals(): SelfSignals {
  const base: SelfSignals = {
    hostname: os.hostname(),
    cgroupId: readIdFromProc(),
    explicitName: (process.env.SQUALE_SELF_CONTAINER ?? "").trim() || undefined,
    explicitStack: (process.env.SQUALE_SELF_STACK ?? "").trim() || undefined,
    inContainer: detectContainer(),
  };
  return override ? { ...base, ...override } : base;
}

const lc = (s: string) => s.toLowerCase();
const idMatch = (a: string, b: string) => !!a && !!b && (a.startsWith(b) || b.startsWith(a));

/** the inventory entries recognised as the backend's own container */
function matchSelf(containers: InvContainer[], s: SelfSignals): { c: InvContainer; by: string }[] {
  const out: { c: InvContainer; by: string }[] = [];
  for (const c of containers) {
    if (s.explicitName && (lc(c.name) === lc(s.explicitName) || idMatch(c.id, s.explicitName))) out.push({ c, by: "réglage explicite" });
    else if (s.cgroupId && idMatch(c.id, s.cgroupId)) out.push({ c, by: "identifiant lu dans le conteneur" });
    else if (s.hostname && (idMatch(c.id, s.hostname) || lc(c.name) === lc(s.hostname))) out.push({ c, by: "nom d’hôte" });
  }
  return out;
}

export function resolveIdentity(containers: InvContainer[], inventoryUsable: boolean, signals: SelfSignals = selfSignals()): SelfIdentity {
  const containerised = signals.inContainer || !!signals.explicitName || !!signals.explicitStack;
  if (!inventoryUsable) return { status: containerised ? "no_inventory" : "not_containerised", names: [], stacks: [], signals: [] };
  const names = new Map<string, string>(); const stacks = new Set<string>(); const how: string[] = [];
  const mark = (c: InvContainer, by: string) => { names.set(lc(c.name), c.name); if (!how.includes(by)) how.push(by); };
  const matched = matchSelf(containers, signals);
  for (const m of matched) { mark(m.c, m.by); if (m.c.stack) stacks.add(m.c.stack); }
  for (const c of containers) {
    if (c.self) { mark(c, "agent Docker (son propre conteneur)"); if (c.stack) stacks.add(c.stack); }
    if (c.squaleRole) { mark(c, "étiquette com.squale.role"); if (c.stack) stacks.add(c.stack); }
  }
  if (signals.explicitStack) { stacks.add(signals.explicitStack); how.push("réglage explicite de la pile"); }
  // Stack metadata absent on the backend's own container: its siblings are the containers sharing a private (non-default) network with it
  for (const m of matched) if (!m.c.stack) {
    const mine = (m.c.networks ?? []).filter((n) => !SHARED_NETWORKS.has(n));
    for (const c of containers) if (mine.length && (c.networks ?? []).some((n) => mine.includes(n))) mark(c, "réseau privé partagé avec Squale");
  }
  // every container of a Squale stack is Squale
  for (const c of containers) if (c.stack && stacks.has(c.stack)) names.set(lc(c.name), c.name);
  const status: IdentityStatus = matched.length ? "identified" : stacks.size ? "stack" : containerised ? "unknown" : "not_containerised";
  return { status, names: [...names.values()], stacks: [...stacks], signals: how };
}
