import { describe, expect, it } from 'vitest';
import type { CatalogFail, CatalogOk, CatalogSample } from '../types';
import { catalogKey, createCatalogCache } from './catalog-cache';
import { memoryStore, type KeyValueStore } from './report-cache';

const ORIGIN = 'https://a.example';

/** The cache reads nothing from a sample but its `origin` and `ok`. */
function okSample(origin = ORIGIN): CatalogOk {
  return { ok: true, origin, summary: 'read' } as unknown as CatalogOk;
}

function failedSample(origin = ORIGIN): CatalogFail {
  return {
    ok: false,
    origin,
    fetchedAt: '2026-12-06T10:00:00.000Z',
    reason: 'not-found',
    summary: 'not read',
  };
}

const failingStore: KeyValueStore = {
  get: () => Promise.reject(new Error('get failed')),
  set: () => Promise.reject(new Error('set failed')),
  delete: () => Promise.reject(new Error('delete failed')),
};

/** A cache over a store of its own, on a clock the test moves. */
function cacheOnClock() {
  const clock = { now: 5_000 };
  const cache = createCatalogCache(memoryStore({ now: () => clock.now }));
  return { cache, clock };
}

describe('catalogKey', () => {
  it('is the catalog key prefix and the SHA-256 hex digest of the origin', () => {
    expect(catalogKey(ORIGIN)).toMatch(/^catalog:v1:[0-9a-f]{64}$/);
    expect(catalogKey(ORIGIN)).not.toBe(catalogKey('https://b.example'));
  });
});

describe('createCatalogCache', () => {
  it('returns a sample that was read until 86,400 s have passed', async () => {
    const { cache, clock } = cacheOnClock();
    const sample = okSample();
    await cache.set(ORIGIN, sample);
    expect(await cache.get(ORIGIN)).toEqual(sample);
    clock.now += 86_400_000 - 1;
    expect(await cache.get(ORIGIN)).toEqual(sample);
    clock.now += 1;
    expect(await cache.get(ORIGIN)).toBeNull();
  });

  it('keeps a failed sample for 600 s only', async () => {
    const { cache, clock } = cacheOnClock();
    const sample = failedSample();
    await cache.set(ORIGIN, sample);
    clock.now += 600_000 - 1;
    expect(await cache.get(ORIGIN)).toEqual(sample);
    clock.now += 1;
    expect(await cache.get(ORIGIN)).toBeNull();
  });

  it('misses for another origin', async () => {
    const { cache } = cacheOnClock();
    await cache.set(ORIGIN, okSample());
    expect(await cache.get('https://b.example')).toBeNull();
  });

  it('misses for a stored value that is not a sample of the origin', async () => {
    const store = memoryStore();
    const cache = createCatalogCache(store);
    for (const value of [
      'text',
      null,
      { origin: 'https://b.example', ok: true },
      { origin: ORIGIN, ok: 'yes' },
    ]) {
      await store.set(catalogKey(ORIGIN), value, 60);
      expect(await cache.get(ORIGIN)).toBeNull();
    }
  });

  it('resolves null from get when the store fails', async () => {
    expect(await createCatalogCache(failingStore).get(ORIGIN)).toBeNull();
  });

  it('resolves set when the store fails', async () => {
    const sample: CatalogSample = okSample();
    await expect(
      createCatalogCache(failingStore).set(ORIGIN, sample),
    ).resolves.toBeUndefined();
  });
});
