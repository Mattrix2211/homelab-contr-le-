import type { Server as HttpServer } from "node:http";
import jwt from "jsonwebtoken";
import { WebSocketServer, type WebSocket } from "ws";
import { env } from "../config/env.js";
import { sessionsRepo, usersRepo, type UserRow } from "../db/repo.js";
import { filterSnapshot } from "../engines/authz.js";
import { onRevocation } from "../engines/revocation.js";
import type { Snapshot } from "../engines/monitoring.js";

function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  const match = header.split(";").map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return match?.slice(name.length + 1);
}

interface Client {
  ws: WebSocket;
  sessionId: string;
  userId: string;
}

// Resolves a session to a live user, or null if it is expired/revoked/gone.
function resolve(sessionId: string): UserRow | null {
  const session = sessionsRepo.findById(sessionId);
  if (!session || new Date(session.expires_at).getTime() <= Date.now()) return null;
  return usersRepo.findById(session.user_id) ?? null;
}

export function createSnapshotBroadcaster(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: "/ws" });
  const clients = new Set<Client>();

  // A ws 'error' event with no listener is rethrown as an uncaught
  // exception by Node's EventEmitter, which crashes the whole process - a
  // single flaky client connection must never take down every connected
  // user. Cleanup still happens via 'close'.
  wss.on("error", (err) => {
    console.error("[ws] server error", err);
  });

  // Revocation closes matching sockets immediately.
  onRevocation((target) => {
    for (const c of clients) {
      if ((target.sessionId && c.sessionId === target.sessionId) || (target.userId && c.userId === target.userId)) {
        c.ws.close(4001, "revoked");
        clients.delete(c);
      }
    }
  });

  wss.on("connection", (ws, req) => {
    ws.on("error", (err) => {
      console.error("[ws] client error", err);
    });

    const token = parseCookie(req.headers.cookie, "hcc_session");
    let client: Client | null = null;
    if (token) {
      try {
        const claims = jwt.verify(token, env.jwtSecret) as { sid: string };
        const user = resolve(claims.sid);
        if (user) client = { ws, sessionId: claims.sid, userId: user.id };
      } catch {
        client = null;
      }
    }

    if (!client) {
      ws.close(4001, "unauthenticated");
      return;
    }

    clients.add(client);
    const c = client;
    ws.on("close", () => clients.delete(c));
  });

  return {
    // Each client gets a snapshot filtered for *its own* user, re-resolved
    // at send time: a revoked/expired session is dropped and a changed
    // role/scope applies immediately.
    broadcast(snapshot: Snapshot) {
      for (const c of clients) {
        if (c.ws.readyState !== c.ws.OPEN) continue;
        const user = resolve(c.sessionId);
        if (!user) {
          c.ws.close(4001, "revoked");
          clients.delete(c);
          continue;
        }
        const payload = JSON.stringify({ type: "snapshot", data: filterSnapshot(user, snapshot) });
        c.ws.send(payload, (err) => {
          if (err) console.error("[ws] send failed", err);
        });
      }
    },
  };
}
