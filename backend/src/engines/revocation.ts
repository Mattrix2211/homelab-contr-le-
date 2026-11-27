// Tiny pub/sub so that revoking a session/user (logout, role change, scope
// change, deletion) closes live WebSocket connections immediately instead
// of waiting for the next broadcast to notice.
type Listener = (target: { sessionId?: string; userId?: string }) => void;
const listeners = new Set<Listener>();

export function onRevocation(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function emitRevocation(target: { sessionId?: string; userId?: string }): void {
  for (const l of listeners) l(target);
}
