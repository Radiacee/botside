import { describe, expect, it } from 'vitest';
import { CACHE } from '../config';
import { memoryStore, type KeyValueStore } from './report-cache';
import {
  createSummaryCache,
  summaryKey,
  type StoredSummary,
} from './summary-cache';

const URL_A = 'https://a.example/';
const FETCHED_AT = '2026-12-06T10:00:00.000Z';
const REPORT = { url: URL_A, fetchedAt: FETCHED_AT };

function summary(patch: Partial<StoredSummary> = {}): StoredSummary {
  return {
    url: URL_A,
    fetchedAt: FETCHED_AT,
    text: 'The page can be fetched and read.',
    source: 'model',
    model: 'anthropic/claude-opus-5.5',
    ...patch,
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
  const store = memoryStore({ now: () => clock.now });
  return { cache: createSummaryCache(store), store, clock };
}

describe('summaryKey', () => {
  it('is the summary key prefix and the SHA-256 hex digest of the URL', () => {
    expect(summaryKey(URL_A)).toMatch(/^summary:v1:[0-9a-f]{64}$/);
    expect(summaryKey(URL_A)).not.toBe(summaryKey('https://b.example/'));
  });
});

describe('createSummaryCache', () => {
  it('returns a summary until CACHE.reportTtlSeconds have passed', async () => {
    const { cache, clock } = cacheOnClock();
    const stored = summary();
    await cache.set(stored);
    expect(await cache.get(REPORT)).toEqual(stored);
    clock.now += CACHE.reportTtlSeconds * 1000 - 1;
    expect(await cache.get(REPORT)).toEqual(stored);
    clock.now += 1;
    expect(await cache.get(REPORT)).toBeNull();
  });

  it("keeps a summary stored with 'short' for CACHE.shortTtlSeconds only", async () => {
    const { cache, clock } = cacheOnClock();
    const stored = summary({ source: 'fallback', model: null });
    await cache.set(stored, 'short');
    clock.now += CACHE.shortTtlSeconds * 1000 - 1;
    expect(await cache.get(REPORT)).toEqual(stored);
    clock.now += 1;
    expect(await cache.get(REPORT)).toBeNull();
  });

  it('misses for another scan of the same URL: a re-scan drops the summary', async () => {
    const { cache } = cacheOnClock();
    await cache.set(summary());
    expect(
      await cache.get({ url: URL_A, fetchedAt: '2026-12-06T10:05:00.000Z' }),
    ).toBeNull();
  });

  it('misses for another URL', async () => {
    const { cache } = cacheOnClock();
    await cache.set(summary());
    expect(
      await cache.get({ url: 'https://b.example/', fetchedAt: FETCHED_AT }),
    ).toBeNull();
  });

  it('misses for a stored value that is not a summary of the report', async () => {
    const { cache, store } = cacheOnClock();
    const withoutText: Partial<StoredSummary> = summary();
    delete withoutText.text;
    for (const value of [
      'text',
      null,
      withoutText,
      { ...summary(), text: 42 },
      { ...summary(), source: 'guess' },
      { ...summary(), model: 7 },
      { ...summary(), url: 'https://b.example/' },
    ]) {
      await store.set(summaryKey(URL_A), value, 60);
      expect(await cache.get(REPORT), JSON.stringify(value)).toBeNull();
    }
  });

  it('resolves null from get, and resolves set, when the store fails', async () => {
    const cache = createSummaryCache(failingStore);
    await expect(cache.set(summary())).resolves.toBeUndefined();
    await expect(cache.set(summary(), 'short')).resolves.toBeUndefined();
    await expect(cache.get(REPORT)).resolves.toBeNull();
  });
});
