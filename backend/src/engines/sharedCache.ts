// Short-lived shared cache with in-flight de-duplication, for read-only collector calls (B3-05e). Entries hold RAW source data keyed by the RESOURCE only —
// never by user, never filtered: every caller applies its own authorisation BEFORE reading the cache and its own field filtering AFTER, so a cached value can
// never carry one account's view to another. Failures (null) are remembered only for a few seconds, so a dead source is not hammered by every viewer.
interface Entry<T> { at: number; ttl: number; value: T }
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
export const cacheStats = { hits: 0, misses: 0, shared: 0 };
const FAIL_TTL_MS = 3000;

export async function shared<T>(key: string, ttlMs: number, load: () => Promise<T | null>): Promise<T | null> {
  const hit = store.get(key) as Entry<T | null> | undefined;
  if (hit && Date.now() - hit.at < hit.ttl) { cacheStats.hits++; return hit.value; }
  const running = inflight.get(key) as Promise<T | null> | undefined;
  if (running) { cacheStats.shared++; return running; }
  cacheStats.misses++;
  const p = (async () => {
    try { const v = await load(); store.set(key, { at: Date.now(), ttl: v === null ? FAIL_TTL_MS : ttlMs, value: v }); return v; }
    catch { store.set(key, { at: Date.now(), ttl: FAIL_TTL_MS, value: null }); return null; }
    finally { inflight.delete(key); }
  })();
  inflight.set(key, p);
  if (store.size > 500) { const now = Date.now(); for (const [k, e] of store) if (now - e.at > e.ttl) store.delete(k); }
  return p;
}
export const clearSharedCache = () => { store.clear(); inflight.clear(); };
