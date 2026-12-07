import { sha256Hex, type KeyValueStore } from '../cache/report-cache';

export interface RateLimiter {
  hit(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
}

/**
 * Best-effort fixed-window counters. Windows start at multiples of `windowMs`; each key has one
 * counter per window, stored with a TTL of the window under `rl:`, the SHA-256 hex of the key
 * and the window start, so a key such as a client IP never reaches the store. A hit past `limit`
 * is refused, is not counted, and says how many whole seconds remain until the window ends.
 * Hits that overlap can under-count, because the store has no atomic increment. A store that
 * fails allows the hit.
 */
export function createRateLimiter(
  store: KeyValueStore,
  now: () => number = Date.now,
): RateLimiter {
  return {
    async hit(key, limit, windowMs) {
      const at = now();
      const windowStart = Math.floor(at / windowMs) * windowMs;
      const counterKey = `rl:${sha256Hex(key)}:${windowStart}`;
      try {
        const stored = await store.get(counterKey);
        const count = (typeof stored === 'number' ? stored : 0) + 1;
        if (count > limit) {
          // The window has not ended yet, so this is at least 1.
          const retryAfterSeconds = Math.ceil(
            (windowStart + windowMs - at) / 1000,
          );
          return { allowed: false, retryAfterSeconds };
        }
        await store.set(counterKey, count, Math.ceil(windowMs / 1000));
      } catch {
        // Limits are best effort: a store that cannot count does not block scans.
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

export interface ConcurrencyGate {
  tryEnter(key?: string): (() => void) | null; // null: the gate is full, or `key` holds its share already
  isFull(): boolean;
  holds(key: string): number; // the places `key` holds now; 0 for a key it does not know
}

/**
 * Admits up to `max` holders at once, and up to `maxPerKey` of them under one key (all `max`
 * by default; a holder without a key counts only against `max`). `tryEnter` returns a release
 * function, or `null` when the gate is full or the key holds its share; `isFull` tells the
 * first without taking a place, and `holds` how many places a key holds now. A key is
 * forgotten when its last place is released.
 */
export function createConcurrencyGate(
  max: number,
  maxPerKey: number = max,
): ConcurrencyGate {
  let holders = 0;
  const perKey = new Map<string, number>();
  const holds = (key: string) => perKey.get(key) ?? 0;
  return {
    isFull: () => holders >= max,
    holds,
    tryEnter(key) {
      if (holders >= max) return null;
      if (key !== undefined && holds(key) >= maxPerKey) return null;
      holders += 1;
      if (key !== undefined) perKey.set(key, holds(key) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holders -= 1;
        if (key === undefined) return;
        const left = holds(key) - 1;
        if (left > 0) perKey.set(key, left);
        else perKey.delete(key);
      };
    },
  };
}
