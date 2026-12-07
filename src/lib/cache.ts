// Tiny in-process TTL cache with in-flight de-duplication.
// Public pages read YouTube + settings data through this so a page view costs ~0 DB round trips.
type Entry = { exp: number; value: Promise<unknown> };

declare global {
  var __pavaniCache: Map<string, Entry> | undefined;
}
const store: Map<string, Entry> = globalThis.__pavaniCache ?? new Map();
globalThis.__pavaniCache = store;

export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.exp > now) return hit.value as Promise<T>;
  const value = fn().catch((e) => {
    store.delete(key);
    throw e;
  });
  store.set(key, { exp: now + ttlMs, value });
  if (store.size > 2000) for (const [k, v] of store) if (v.exp < now) store.delete(k);
  return value;
}

export function invalidate(...prefixes: string[]) {
  for (const k of store.keys()) if (prefixes.some((p) => k.startsWith(p))) store.delete(k);
}
