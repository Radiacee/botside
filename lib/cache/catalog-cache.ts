import { CACHE } from '../config';
import type { CatalogSample } from '../types';
import { sha256Hex, type KeyValueStore } from './report-cache';

/** Product data samples by store origin. */
export interface CatalogCache {
  get(origin: string): Promise<CatalogSample | null>;
  set(origin: string, sample: CatalogSample): Promise<void>;
}

/** `CACHE.catalogKeyPrefix` and the SHA-256 hex digest of `origin`, hashed as given. */
export function catalogKey(origin: string): string {
  return CACHE.catalogKeyPrefix + sha256Hex(origin);
}

/** Only `set` writes catalog keys, so a stored object carrying the origin and `ok` is its sample. */
function isSampleOf(value: unknown, origin: string): value is CatalogSample {
  return (
    typeof value === 'object' &&
    value !== null &&
    'origin' in value &&
    value.origin === origin &&
    'ok' in value &&
    typeof value.ok === 'boolean'
  );
}

/**
 * Samples by origin, kept for `CACHE.reportTtlSeconds` when the store's product data was read,
 * or for `CACHE.shortTtlSeconds` when it was not, so a later try can see the store again. A
 * stored sample of another origin is a miss. The cache never fails a sample: when the store
 * fails, `get` resolves `null` and `set` resolves.
 */
export function createCatalogCache(store: KeyValueStore): CatalogCache {
  return {
    async get(origin) {
      try {
        const value = await store.get(catalogKey(origin));
        return isSampleOf(value, origin) ? value : null;
      } catch {
        return null;
      }
    },
    async set(origin, sample) {
      try {
        const ttlSeconds = sample.ok
          ? CACHE.reportTtlSeconds
          : CACHE.shortTtlSeconds;
        await store.set(catalogKey(origin), sample, ttlSeconds);
      } catch {
        // If the sample cannot be stored, the next request for it samples again.
      }
    },
  };
}
