import { createHash } from 'node:crypto';
import { getCache } from '@vercel/functions';
import { CACHE } from '../config';
import type { AuditReport } from '../types';

/** The SHA-256 hex digest of `text`. Store keys are built from it so no raw URL or IP is stored. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Where the report cache and the rate limiter keep entries. `get` resolves `null` on a miss. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * An in-process LRU store. Like the serialising runtime cache, it stores and returns structured
 * clones, so changing a value after `set` or after `get` cannot change the stored entry. An entry
 * expires `ttlSeconds` after it was written: reading it then is a miss and deletes it. Reads and
 * writes make an entry the most recently used, and a write beyond `maxEntries` evicts the least
 * recently used one.
 */
export function memoryStore({
  maxEntries = CACHE.maxMemoryEntries,
  now = Date.now,
}: { maxEntries?: number; now?: () => number } = {}): KeyValueStore {
  // A Map iterates in insertion order, so re-inserting an entry makes it the most recent.
  const entries = new Map<string, { value: unknown; expiresAt: number }>();
  return {
    async get(key) {
      const entry = entries.get(key);
      if (entry === undefined) return null;
      entries.delete(key);
      if (now() >= entry.expiresAt) return null;
      entries.set(key, entry);
      return structuredClone(entry.value);
    },
    async set(key, value, ttlSeconds) {
      const entry = {
        value: structuredClone(value),
        expiresAt: now() + ttlSeconds * 1000,
      };
      entries.delete(key);
      entries.set(key, entry);
      for (const oldest of entries.keys()) {
        if (entries.size <= maxEntries) break;
        entries.delete(oldest);
      }
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}

/** What a runtime store keeps: finished reports, or the rate limiter's counters. */
export type StoreUse = 'reports' | 'counters';

// Counters are small, two for each audit, and expire with their ten-minute window: 10,000 are
// more than one instance, with its few audits at a time, writes in a window.
const MAX_COUNTERS = 10_000;

// Off Vercel, reports and counters each have one in-process store, shared by every caller, so
// that reports cannot evict counters and so reset the limits.
const sharedMemoryStores: Record<StoreUse, KeyValueStore> = {
  reports: memoryStore(),
  counters: memoryStore({ maxEntries: MAX_COUNTERS }),
};

/**
 * Where to keep `use`: on Vercel, the host's runtime cache, which hashes keys with SHA-256
 * instead of its 32-bit default; elsewhere, the in-process store of that use, which every
 * caller shares. Never throws. `getCache()` only wraps the cache, which each operation looks
 * up: when no runtime cache is available, @vercel/functions falls back to its own in-memory
 * cache, and its client logs a failed request instead of rejecting. So the `catch` guards only
 * against an unexpected throw.
 */
export function runtimeStore(use: StoreUse): KeyValueStore {
  // Off Vercel, getCache() would fall back to its own unbounded map and print a warning.
  if (process.env.VERCEL === undefined) return sharedMemoryStores[use];
  try {
    const cache = getCache({ keyHashFunction: sha256Hex });
    return {
      get: async (key) => cache.get(key),
      set: async (key, value, ttlSeconds) =>
        cache.set(key, value, { ttl: ttlSeconds }),
      delete: async (key) => cache.delete(key),
    };
  } catch {
    return sharedMemoryStores[use];
  }
}

/** `CACHE.keyPrefix` and the SHA-256 hex digest of `url`, hashed as given: normalise it first. */
export function cacheKey(url: string): string {
  return CACHE.keyPrefix + sha256Hex(url);
}

export interface ReportCache {
  get(url: string): Promise<AuditReport | null>;
  set(url: string, report: AuditReport): Promise<void>;
  delete(url: string): Promise<void>;
}

/** Only `set` writes report keys, so a stored object carrying the requested `url` is its report. */
function isReportFor(value: unknown, url: string): value is AuditReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'url' in value &&
    value.url === url
  );
}

// A report that could not be scored may come from a brief outage, so it is kept for ten
// minutes only and a later scan can see the site again.
const NOT_ASSESSABLE_TTL_SECONDS = 10 * 60;

/**
 * Finished reports by normalised URL, kept for `CACHE.reportTtlSeconds`, or for ten minutes when
 * the report could not be scored. A stored report whose `url` differs from the requested one is
 * a miss. The cache never fails an audit: when the store fails, `get` resolves `null` and `set`
 * and `delete` resolve.
 */
export function createReportCache(store: KeyValueStore): ReportCache {
  return {
    async get(url) {
      try {
        const value = await store.get(cacheKey(url));
        return isReportFor(value, url) ? value : null;
      } catch {
        return null;
      }
    },
    async set(url, report) {
      try {
        const ttlSeconds = report.score.assessable
          ? CACHE.reportTtlSeconds
          : NOT_ASSESSABLE_TTL_SECONDS;
        await store.set(cacheKey(url), report, ttlSeconds);
      } catch {
        // If the report cannot be stored, the next request for it scans again.
      }
    },
    async delete(url) {
      try {
        await store.delete(cacheKey(url));
      } catch {
        // The entry expires with its TTL.
      }
    },
  };
}
