import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { createCatalogCache } from '@/lib/cache/catalog-cache';
import {
  createSummaryCache,
  type StoredSummary,
} from '@/lib/cache/summary-cache';
import {
  createReportCache,
  memoryStore,
  type ReportCache,
} from '@/lib/cache/report-cache';
// A mock from the test setup (test/helpers/hermetic-dns.ts): a host the fixture map does not
// cover finds no address, and no test sends a DNS query.
import { resolveAddresses } from '@/lib/fetch/dns-lookup';
import { CACHE, RATE } from '@/lib/config';
import {
  createConcurrencyGate,
  createRateLimiter,
} from '@/lib/http/rate-limit';
import { FETCH_IDS } from '@/lib/ids';
import { botUserAgent } from '@/lib/site';
import type {
  AuditReport,
  AuditResult,
  SafeFetch,
  SafeFetchOptions,
} from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { createRuntime, getRuntime } from './runtime';

const TIDEWATER_ORIGIN = 'https://tidewater.example';
const TIDEWATER = `${TIDEWATER_ORIGIN}/`;
const ROBOTS = `${TIDEWATER_ORIGIN}/robots.txt`;
const FERNHILL_PRODUCT =
  'https://fernhill-botanics.example/product/monstera-deliciosa/';
const PREVIEW = 'https://preview.example';

let server: FixtureServer;

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater', 'fernhill'] });
});
afterAll(() => server.close());
beforeEach(() => server.resetRequests());
afterEach(() => vi.restoreAllMocks());

/**
 * A runtime that reaches the fixture sites, with a cache of its own, and the URLs it has
 * fetched so far.
 */
function fixtureRuntime(
  env: Record<string, string | undefined> = {},
  cache: ReportCache = createReportCache(memoryStore()),
) {
  const fetched: string[] = [];
  const fixtureFetch = createFixtureFetch(server);
  const fetch: SafeFetch = (url, options) => {
    fetched.push(url);
    return fixtureFetch(url, options);
  };
  return { runtime: createRuntime(env, { fetch, cache }), fetched, cache };
}

function reportUrl(result: AuditResult): string | null {
  return result.ok ? result.report.url : null;
}

/** The URLs that one audit of `url` fetches, by a runtime of its own. */
async function fetchesOfOneAudit(url: string): Promise<string[]> {
  const { runtime, fetched } = fixtureRuntime();
  await runtime.audit(url);
  return fetched;
}

describe('runtime.audit', () => {
  it('runs one audit for two calls at once on the same URL', async () => {
    const one = await fetchesOfOneAudit(TIDEWATER);
    const { runtime, fetched } = fixtureRuntime();
    const [first, second] = await Promise.all([
      runtime.audit(TIDEWATER),
      runtime.audit(TIDEWATER),
    ]);
    expect(first.result.ok).toBe(true);
    expect(second.result).toEqual(first.result);
    expect(fetched.filter((url) => url === ROBOTS)).toHaveLength(1);
    expect(fetched.toSorted()).toEqual(one.toSorted());
  });

  it('runs one audit for two spellings of the same URL at once', async () => {
    const one = await fetchesOfOneAudit(TIDEWATER);
    const { runtime, fetched } = fixtureRuntime();
    const [first, second] = await Promise.all([
      runtime.audit('https://Tidewater.example/#x'),
      runtime.audit(TIDEWATER),
    ]);
    expect(second.result).toEqual(first.result);
    expect(fetched.toSorted()).toEqual(one.toSorted());
  });

  it('joins an audit in flight even when its cache read ends after that audit settled', async () => {
    const one = await fetchesOfOneAudit(TIDEWATER);
    // The first audit's robots.txt request waits until the second call has started, so
    // that call starts while the audit is in flight.
    let sendRobots: () => void = () => {};
    const robotsHeld = new Promise<void>((resolve) => {
      sendRobots = resolve;
    });
    const fetched: string[] = [];
    const fixtureFetch = createFixtureFetch(server);
    const fetch: SafeFetch = async (url, options) => {
      fetched.push(url);
      if (url === ROBOTS) await robotsHeld;
      return fixtureFetch(url, options);
    };
    // A cache read by the second call would start before the audit caches its report, and
    // is held until that audit has settled.
    let endRead: () => void = () => {};
    const readHeld = new Promise<void>((resolve) => {
      endRead = resolve;
    });
    const cache = createReportCache(memoryStore());
    vi.spyOn(cache, 'get')
      .mockResolvedValueOnce(null)
      .mockImplementationOnce(async () => {
        await readHeld;
        return null;
      });
    const runtime = createRuntime({}, { fetch, cache });

    const first = runtime.audit(TIDEWATER);
    await vi.waitFor(() => expect(fetched).toContain(ROBOTS));
    const second = runtime.audit(TIDEWATER);
    sendRobots();
    const firstDone = await first;
    endRead();

    expect(await second).toEqual({ result: firstDone.result, cache: 'miss' });
    expect(fetched.toSorted()).toEqual(one.toSorted());
  });

  it('answers from the cache, without fetching, once an audit has finished', async () => {
    const { runtime, fetched } = fixtureRuntime();
    const first = await runtime.audit(TIDEWATER);
    expect(first.cache).toBe('miss');
    const count = fetched.length;
    expect(count).toBeGreaterThan(0);

    const second = await runtime.audit(TIDEWATER);
    expect(second).toEqual({ result: first.result, cache: 'hit' });
    expect(fetched).toHaveLength(count);
  });

  it('keeps one cache entry for every spelling of a URL', async () => {
    const { runtime, fetched } = fixtureRuntime();
    const first = await runtime.audit('https://Tidewater.example/#x');
    expect(reportUrl(first.result)).toBe(TIDEWATER);
    const count = fetched.length;

    const second = await runtime.audit(TIDEWATER);
    expect(second.cache).toBe('hit');
    expect(reportUrl(second.result)).toBe(TIDEWATER);
    expect(fetched).toHaveLength(count);
  });

  it('refuses an invalid URL without fetching or caching', async () => {
    const { runtime, fetched, cache } = fixtureRuntime();
    const set = vi.spyOn(cache, 'set');
    for (const [url, code] of [
      ['http://127.0.0.1/', 'blocked-url'],
      ['https://exa mple.com/', 'invalid-url'],
    ]) {
      expect(await runtime.audit(url)).toEqual({
        result: { ok: false, error: { code, message: expect.any(String) } },
        cache: 'miss',
      });
    }
    expect(fetched).toEqual([]);
    expect(set).not.toHaveBeenCalled();
  });

  it('refuses to scan its own report page and API', async () => {
    const { runtime, fetched, cache } = fixtureRuntime({
      BOTSIDE_SITE_URL: 'https://botside.example',
    });
    const set = vi.spyOn(cache, 'set');
    const { result } = await runtime.audit(
      'https://botside.example/report?url=tidewater.example',
    );
    expect(result).toEqual({
      ok: false,
      error: { code: 'self-scan', message: expect.any(String) },
    });
    expect(fetched).toEqual([]);
    expect(set).not.toHaveBeenCalled();
  });

  it('runs a new audit once the one in flight has settled', async () => {
    const forgetful: ReportCache = {
      get: async () => null,
      set: async () => {},
      delete: async () => {},
    };
    const { runtime, fetched } = fixtureRuntime({}, forgetful);
    await runtime.audit(TIDEWATER);
    const count = fetched.length;
    await runtime.audit(TIDEWATER);
    expect(fetched).toHaveLength(2 * count);
  });

  it("stamps reports with the host's region", async () => {
    const { runtime } = fixtureRuntime({ VERCEL_REGION: 'fra1' });
    const { result } = await runtime.audit(TIDEWATER);
    expect(result.ok && result.report.region).toBe('fra1');
  });

  it('passes on the cause of an internal error, for the log, and caches nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const cache = createReportCache(memoryStore());
    const set = vi.spyOn(cache, 'set');
    const runtime = createRuntime(
      {},
      {
        fetch: createFixtureFetch(server),
        cache,
        now: () => {
          throw new Error('broken clock');
        },
      },
    );

    expect(await runtime.audit(TIDEWATER)).toEqual({
      result: {
        ok: false,
        error: {
          code: 'internal',
          message: 'The audit could not be completed.',
        },
      },
      cache: 'miss',
      cause: 'Error: broken clock',
    });
    expect(set).not.toHaveBeenCalled();
  });
});

/** A stub fetch that records every call and answers each with a failure, fetching nothing. */
function recordingFetch() {
  const calls: { url: string; options: SafeFetchOptions | undefined }[] = [];
  const fetch: SafeFetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: false, code: 'network', ms: 0 };
  };
  return { fetch, calls };
}

/** How many requests the fixture server gets for one audit of `url`, by a runtime of its own. */
async function requestsOfOneAudit(url: string): Promise<number> {
  server.resetRequests();
  await fetchesOfOneAudit(url);
  const count = server.requests.length;
  server.resetRequests();
  return count;
}

describe('runtime.start', () => {
  it('streams one summary per fetch, then the outcome, and caches the report', async () => {
    const { runtime } = fixtureRuntime();
    const started = runtime.start(TIDEWATER);
    expect(started).toMatchObject({ ok: true, joined: false });
    if (!started.ok) return;
    const { audit } = started;
    expect(audit.url).toBe(TIDEWATER);

    const settled: string[] = [];
    void audit.rows.robots.then(() => settled.push('robots'));
    void audit.outcome.then(() => settled.push('outcome'));
    expect(await audit.rows.robots).toMatchObject({
      id: 'robots',
      status: 200,
    });

    expect(Object.keys(audit.rows).toSorted()).toEqual(FETCH_IDS.toSorted());
    const rows = await Promise.all(Object.values(audit.rows));
    expect(JSON.stringify(rows)).not.toContain('"body"');
    expect(JSON.stringify(rows)).not.toContain('"headers"');

    const outcome = await audit.outcome;
    expect(settled).toEqual(['robots', 'outcome']);
    expect(outcome.result.ok).toBe(true);
    expect(await runtime.peek(TIDEWATER)).toEqual(
      outcome.result.ok ? outcome.result.report : null,
    );
  });

  it('settles the rows of fetches that do not apply to the site as null', async () => {
    const { runtime } = fixtureRuntime();
    const started = runtime.start(FERNHILL_PRODUCT);
    if (!started.ok) throw new Error('expected the audit to start');
    const { rows, outcome } = started.audit;
    expect(await rows.productsJson).toBeNull();
    expect(await rows.productPage).toBeNull();
    expect(await rows.agentsMd).toBeNull();
    await outcome;
  });

  it('joins the audit in flight for every spelling of its URL, and forgets it once it settles', async () => {
    const one = await requestsOfOneAudit(TIDEWATER);
    const { runtime } = fixtureRuntime();
    const first = runtime.start(TIDEWATER);
    if (!first.ok) throw new Error('expected the audit to start');

    const second = runtime.start('https://Tidewater.example/#x');
    expect(second).toEqual({ ok: true, audit: first.audit, joined: true });
    expect(runtime.inFlight(TIDEWATER)).toBe(first.audit);

    await first.audit.outcome;
    expect(runtime.inFlight(TIDEWATER)).toBeNull();
    expect(server.requests).toHaveLength(one);
  });

  it('refuses a blocked URL and its own site without fetching', () => {
    const { runtime, fetched } = fixtureRuntime({
      BOTSIDE_SITE_URL: 'https://botside.example',
    });
    expect(runtime.start('http://127.0.0.1/')).toEqual({
      ok: false,
      error: { code: 'blocked-url', message: expect.any(String) },
    });
    expect(runtime.start('https://botside.example/report?url=x')).toEqual({
      ok: false,
      error: { code: 'self-scan', message: expect.any(String) },
    });
    expect(fetched).toEqual([]);
  });

  it("passes the call's own origins on to every fetch, and refuses them", async () => {
    const { fetch, calls } = recordingFetch();
    const runtime = createRuntime(
      {},
      { fetch, cache: createReportCache(memoryStore()) },
    );
    const options = { selfOrigins: [PREVIEW] };

    const started = runtime.start(TIDEWATER, options);
    if (!started.ok) throw new Error('expected the audit to start');
    await started.audit.outcome;
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.options?.selfOrigins).toEqual([PREVIEW]);
    }

    calls.length = 0;
    expect(runtime.start(`${PREVIEW}/report?url=x`, options)).toMatchObject({
      ok: false,
      error: { code: 'self-scan' },
    });
    expect(calls).toEqual([]);
  });

  it('refuses the Vercel hosts of its own deployment', () => {
    const { fetch, calls } = recordingFetch();
    const runtime = createRuntime(
      {
        BOTSIDE_SITE_URL: 'https://botside.example',
        VERCEL_URL: 'botside-abc.vercel.app',
      },
      { fetch },
    );
    expect(
      runtime.start('https://botside-abc.vercel.app/api/audit'),
    ).toMatchObject({ ok: false, error: { code: 'self-scan' } });
    expect(calls).toEqual([]);
  });

  it('settles every row and the outcome when the fetch throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch: SafeFetch = async () => {
      throw new Error('broken fetch');
    };
    const runtime = createRuntime(
      {},
      { fetch, cache: createReportCache(memoryStore()) },
    );
    const started = runtime.start(TIDEWATER);
    if (!started.ok) throw new Error('expected the audit to start');
    const rows = await Promise.all(Object.values(started.audit.rows));
    expect(rows).toHaveLength(FETCH_IDS.length);
    await expect(started.audit.outcome).resolves.toBeDefined();
    expect(runtime.inFlight(TIDEWATER)).toBeNull();
  });

  it('answers an audit that cannot start as an internal error, and logs it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runtime = createRuntime(
      {},
      {
        fetch: createFixtureFetch(server),
        cache: createReportCache(memoryStore()),
        now: () => {
          throw new Error('broken clock');
        },
      },
    );
    expect(runtime.start(TIDEWATER)).toEqual({
      ok: false,
      error: { code: 'internal', message: 'The audit could not be completed.' },
    });
    expect(error).toHaveBeenCalledTimes(1);
    expect(runtime.inFlight(TIDEWATER)).toBeNull();
  });
});

describe('runtime.audit with options', () => {
  it("passes the call's own origins on to every fetch", async () => {
    const { fetch, calls } = recordingFetch();
    const runtime = createRuntime(
      {},
      { fetch, cache: createReportCache(memoryStore()) },
    );
    await runtime.audit(TIDEWATER, { selfOrigins: [PREVIEW] });
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.options?.selfOrigins).toEqual([PREVIEW]);
    }
    expect(
      (await runtime.audit(`${PREVIEW}/api/audit`, { selfOrigins: [PREVIEW] }))
        .result,
    ).toMatchObject({ ok: false, error: { code: 'self-scan' } });
  });
});

describe('runtime.peek', () => {
  it('reads the cache without fetching', async () => {
    const { runtime, fetched } = fixtureRuntime();
    expect(await runtime.peek(TIDEWATER)).toBeNull();
    expect(fetched).toEqual([]);

    const { result } = await runtime.audit(TIDEWATER);
    const count = fetched.length;
    expect(await runtime.peek('https://TIDEWATER.example/#top')).toEqual(
      result.ok ? result.report : null,
    );
    expect(fetched).toHaveLength(count);
  });

  it('is null for an invalid URL', async () => {
    const { runtime } = fixtureRuntime();
    expect(await runtime.peek('http://127.0.0.1/')).toBeNull();
    expect(await runtime.peek('')).toBeNull();
  });
});

describe('createRuntime', () => {
  // BOTSIDE_FIXTURE_ORIGINS for tidewater, on the port the fixture server listens on.
  function fixtureOrigins(): string {
    return `${TIDEWATER_ORIGIN}=${server.hostMap[TIDEWATER_ORIGIN]}`;
  }

  it('reaches the fixture origins as BotsideBot of its own site', async () => {
    const runtime = createRuntime({
      BOTSIDE_SITE_URL: 'https://botside.example',
      BOTSIDE_FIXTURE_ORIGINS: fixtureOrigins(),
    });
    expect(await runtime.fetch(ROBOTS)).toMatchObject({
      ok: true,
      status: 200,
    });
    expect(
      server.requests.map((request) => request.headers['user-agent']),
    ).toEqual([botUserAgent('https://botside.example')]);
  });

  it('ignores the fixture origins on Vercel', async () => {
    const runtime = createRuntime({
      VERCEL: '1',
      BOTSIDE_FIXTURE_ORIGINS: fixtureOrigins(),
    });
    expect(await runtime.fetch(ROBOTS)).toMatchObject({
      ok: false,
      code: 'dns',
    });
    expect(resolveAddresses).toHaveBeenCalledWith(
      'tidewater.example',
      expect.anything(),
    );
    expect(server.requests).toEqual([]);
  });

  it('keeps its scan counts apart from its reports, so reports cannot evict them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // The middle of a ten-minute window, which cannot turn over during the test.
    vi.setSystemTime(new Date('2026-12-06T12:05:00Z'));
    try {
      const runtime = createRuntime({});
      const client = 'ip:203.0.113.77';
      for (let n = 0; n < 3; n++) {
        await runtime.limiter.hit(client, 3, RATE.windowMs);
      }
      for (let n = 0; n <= CACHE.maxMemoryEntries; n++) {
        const url = `https://report-${n}.example/`;
        await runtime.cache.set(url, {
          url,
          score: { assessable: true },
        } as unknown as AuditReport);
      }

      expect(await runtime.limiter.hit(client, 3, RATE.windowMs)).toEqual({
        allowed: false,
        retryAfterSeconds: 300,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares neither a report nor a counter between runtimes with stores of their own', async () => {
    const clock = Date.parse('2026-12-06T12:05:00Z');
    const now = () => clock;
    function isolatedRuntime() {
      return createRuntime(
        {},
        {
          fetch: createFixtureFetch(server),
          cache: createReportCache(memoryStore({ now })),
          catalogs: createCatalogCache(memoryStore({ now })),
          summaries: createSummaryCache(memoryStore({ now })),
          limiter: createRateLimiter(memoryStore({ now }), now),
          gate: createConcurrencyGate(1),
        },
      );
    }
    const one = isolatedRuntime();
    const other = isolatedRuntime();

    await one.audit(TIDEWATER);
    expect(await one.peek(TIDEWATER)).not.toBeNull();
    expect(await other.peek(TIDEWATER)).toBeNull();

    const summary: StoredSummary = {
      url: TIDEWATER,
      fetchedAt: '2026-12-06T12:05:00.000Z',
      text: 'A summary.',
      source: 'fallback',
      model: null,
    };
    await one.summaries.set(summary);
    expect(await one.summaries.get(summary)).toEqual(summary);
    expect(await other.summaries.get(summary)).toBeNull();

    expect((await one.limiter.hit('ip:x', 1, RATE.windowMs)).allowed).toBe(
      true,
    );
    expect((await one.limiter.hit('ip:x', 1, RATE.windowMs)).allowed).toBe(
      false,
    );
    expect((await other.limiter.hit('ip:x', 1, RATE.windowMs)).allowed).toBe(
      true,
    );

    const release = one.gate.tryEnter();
    expect(one.gate.isFull()).toBe(true);
    expect(other.gate.isFull()).toBe(false);
    release?.();
  });

  it("refuses a third place at once to one key through the runtime's own gate", () => {
    const { gate } = createRuntime({});
    const first = gate.tryEnter('a');
    const second = gate.tryEnter('a');
    expect(first).toBeTypeOf('function');
    expect(second).toBeTypeOf('function');
    expect(gate.tryEnter('a')).toBeNull();
    expect(gate.isFull()).toBe(false);
    first?.();
    second?.();
  });

  it('takes the region from VERCEL_REGION', () => {
    expect(createRuntime({ VERCEL_REGION: 'fra1' }).region).toBe('fra1');
    expect(createRuntime({}).region).toBeNull();
  });
});

describe('getRuntime', () => {
  it('builds one runtime and keeps it', () => {
    expect(getRuntime()).toBe(getRuntime());
  });

  it('keeps one runtime across separately loaded copies of this module', async () => {
    const first = getRuntime();
    vi.resetModules();
    const copy = await import('./runtime');
    expect(copy.getRuntime()).toBe(first);
  });
});
