import { getCache, type RuntimeCache } from '@vercel/functions';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CACHE } from '../config';
import type { AuditReport } from '../types';
import {
  cacheKey,
  createReportCache,
  memoryStore,
  runtimeStore,
  type KeyValueStore,
} from './report-cache';

vi.mock('@vercel/functions', () => ({ getCache: vi.fn() }));

const URL_A = 'https://a.example/';
const URL_A_SHA256 =
  'befde498a45b6c82084a07709548fe6ff7cad85ae6f76a971ad9afaa83f20595';

/** The cache reads nothing from a report but its `url` and whether it could be scored. */
function report(url: string, assessable = true): AuditReport {
  return {
    reportVersion: 1,
    url,
    score: { assessable },
  } as unknown as AuditReport;
}

const failingStore: KeyValueStore = {
  get: () => Promise.reject(new Error('get failed')),
  set: () => Promise.reject(new Error('set failed')),
  delete: () => Promise.reject(new Error('delete failed')),
};

describe('cacheKey', () => {
  it('is the key prefix and the SHA-256 hex digest of the URL', () => {
    expect(cacheKey(URL_A)).toMatch(/^report:v1:[0-9a-f]{64}$/);
    expect(cacheKey(URL_A)).toBe(`report:v1:${URL_A_SHA256}`);
  });

  it('hashes the URL exactly as given', () => {
    expect(cacheKey('https://A.example/')).toBe(
      'report:v1:b1fd5067f4d78c1977eb10da79002e6bd84f75638b3a64a5cb5ee8bfa55a848d',
    );
  });
});

describe('createReportCache', () => {
  it('returns a stored report until 86,400 s have passed', async () => {
    let clock = 5_000;
    const cache = createReportCache(memoryStore({ now: () => clock }));
    const stored = report(URL_A);

    await cache.set(URL_A, stored);
    expect(await cache.get(URL_A)).toEqual(stored);
    clock += 86_400_000 - 1;
    expect(await cache.get(URL_A)).toEqual(stored);
    clock += 1;
    expect(await cache.get(URL_A)).toBeNull();
  });

  it('keeps a report that could not be scored for 10 minutes only', async () => {
    let clock = 5_000;
    const store = memoryStore({ now: () => clock });
    const set = vi.spyOn(store, 'set');
    const cache = createReportCache(store);
    const stored = report(URL_A, false);

    await cache.set(URL_A, stored);
    expect(set).toHaveBeenCalledWith(cacheKey(URL_A), stored, 600);
    clock += 600_000 - 1;
    expect(await cache.get(URL_A)).toEqual(stored);
    clock += 1;
    expect(await cache.get(URL_A)).toBeNull();
  });

  it.each([
    ['a report for another URL', report('https://b.example/')],
    ['a string', URL_A],
    ['null', null],
  ])('misses when the stored entry is %s', async (_, value) => {
    const store = memoryStore();
    await store.set(cacheKey(URL_A), value, 60);
    expect(await createReportCache(store).get(URL_A)).toBeNull();
  });

  it('deletes a stored report', async () => {
    const cache = createReportCache(memoryStore());
    await cache.set(URL_A, report(URL_A));
    await cache.delete(URL_A);
    expect(await cache.get(URL_A)).toBeNull();
  });

  it('never rejects when the store fails', async () => {
    const cache = createReportCache(failingStore);
    await expect(cache.get(URL_A)).resolves.toBeNull();
    await expect(cache.set(URL_A, report(URL_A))).resolves.toBeUndefined();
    await expect(cache.delete(URL_A)).resolves.toBeUndefined();
  });
});

describe('memoryStore', () => {
  it('evicts the least recently used entry, counting reads as use', async () => {
    const store = memoryStore({ maxEntries: 2 });
    await store.set('a', 1, 60);
    await store.set('b', 2, 60);
    await store.get('a');
    await store.set('c', 3, 60);

    expect(await store.get('b')).toBeNull();
    expect(await store.get('a')).toBe(1);
    expect(await store.get('c')).toBe(3);
  });

  it('counts a write as use', async () => {
    const store = memoryStore({ maxEntries: 2 });
    await store.set('a', 1, 60);
    await store.set('b', 2, 60);
    await store.set('a', 10, 60);
    await store.set('c', 3, 60);

    expect(await store.get('b')).toBeNull();
    expect(await store.get('a')).toBe(10);
  });

  it('treats an expired entry as a miss and deletes it', async () => {
    let clock = 0;
    const store = memoryStore({ maxEntries: 2, now: () => clock });
    await store.set('long', 'kept', 60);
    await store.set('short', 'gone', 1);

    clock = 999;
    expect(await store.get('short')).toBe('gone');
    clock = 1_000;
    expect(await store.get('short')).toBeNull();
    // Deleted on that read, so this write evicts nothing.
    await store.set('new', 'added', 60);
    expect(await store.get('long')).toBe('kept');
    expect(await store.get('new')).toBe('added');
  });

  it('stores and returns copies, so changing a value cannot change the cache', async () => {
    const store = memoryStore();
    const written = { url: URL_A, checks: [{ status: 'pass' }] };
    await store.set('k', written, 60);
    written.checks[0].status = 'fail';

    const read = (await store.get('k')) as typeof written;
    expect(read).toEqual({ url: URL_A, checks: [{ status: 'pass' }] });
    read.checks[0].status = 'fail';
    expect(await store.get('k')).toEqual({
      url: URL_A,
      checks: [{ status: 'pass' }],
    });
  });

  it(`holds ${CACHE.maxMemoryEntries} entries by default`, async () => {
    const store = memoryStore();
    for (let i = 0; i <= CACHE.maxMemoryEntries; i++) {
      await store.set(`k${i}`, i, 60);
    }
    expect(await store.get('k0')).toBeNull();
    expect(await store.get('k1')).toBe(1);
  });
});

describe('runtimeStore', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(getCache).mockReset();
  });

  it('uses one shared in-memory store per use off Vercel, without the runtime cache', async () => {
    vi.stubEnv('VERCEL', undefined);
    expect(() => runtimeStore('reports')).not.toThrow();

    await runtimeStore('reports').set('runtime-test:off', 'shared', 60);
    expect(await runtimeStore('reports').get('runtime-test:off')).toBe(
      'shared',
    );
    expect(getCache).not.toHaveBeenCalled();
  });

  it('keeps counters apart from reports off Vercel, so reports cannot evict them', async () => {
    vi.stubEnv('VERCEL', undefined);
    const counters = runtimeStore('counters');
    const reports = runtimeStore('reports');
    await counters.set('runtime-test:counter', 3, 600);
    for (let n = 0; n <= CACHE.maxMemoryEntries; n++) {
      await reports.set(`runtime-test:report-${n}`, n, 60);
    }

    expect(await counters.get('runtime-test:counter')).toBe(3);
    expect(await reports.get('runtime-test:counter')).toBeNull();
    expect(await counters.get('runtime-test:report-0')).toBeNull();
  });

  it('keeps 10,000 counters, more than an instance writes in one window', async () => {
    vi.stubEnv('VERCEL', undefined);
    const counters = runtimeStore('counters');
    for (let n = 0; n < 10_000; n++) {
      await counters.set(`runtime-test:count-${n}`, n, 600);
    }
    expect(await counters.get('runtime-test:count-0')).toBe(0);

    await counters.set('runtime-test:count-10000', 10_000, 600);
    expect(await counters.get('runtime-test:count-1')).toBeNull();
  });

  it('falls back to the shared in-memory store of its use when the runtime cache errors', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.mocked(getCache).mockImplementation(() => {
      throw new Error('no runtime cache');
    });
    expect(() => runtimeStore('counters')).not.toThrow();
    expect(getCache).toHaveBeenCalled();

    await runtimeStore('counters').set('runtime-test:error', 'shared', 60);
    vi.stubEnv('VERCEL', undefined);
    expect(await runtimeStore('counters').get('runtime-test:error')).toBe(
      'shared',
    );
    expect(await runtimeStore('reports').get('runtime-test:error')).toBeNull();
  });

  it('reads, writes with the TTL and deletes through the runtime cache on Vercel', async () => {
    vi.stubEnv('VERCEL', '1');
    const runtime: RuntimeCache = {
      get: vi.fn(async () => 'cached'),
      set: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      expireTag: vi.fn(async () => {}),
    };
    vi.mocked(getCache).mockReturnValue(runtime);
    const store = runtimeStore('reports');

    expect(await store.get('k')).toBe('cached');
    await store.set('k', 'v', 60);
    await store.delete('k');
    expect(runtime.get).toHaveBeenCalledWith('k');
    expect(runtime.set).toHaveBeenCalledWith('k', 'v', { ttl: 60 });
    expect(runtime.delete).toHaveBeenCalledWith('k');
  });

  it('has the runtime cache hash keys with SHA-256, not its 32-bit default', () => {
    vi.stubEnv('VERCEL', '1');
    runtimeStore('counters');

    const [options] = vi.mocked(getCache).mock.calls[0] ?? [];
    expect(options?.keyHashFunction?.(URL_A)).toBe(URL_A_SHA256);
  });
});
