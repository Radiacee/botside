import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { createCatalogCache } from '@/lib/cache/catalog-cache';
import { createReportCache, memoryStore } from '@/lib/cache/report-cache';
import { RATE } from '@/lib/config';
import {
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
} from '@/lib/http/rate-limit';
import type { SafeFetch } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { ownOrigins, type Caller } from './admission';
import { auditForCaller } from './audit';
import { createRuntime } from './runtime';

const TIDEWATER = 'https://tidewater.example/';
const ENV = { BOTSIDE_SITE_URL: 'https://botside.example' };
// The start of a ten-minute rate window, so a test's scans never cross into the next one.
const START = Date.parse('2026-12-06T10:00:00.000Z');

let server: FixtureServer;

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater'] });
});
afterAll(() => server.close());
afterEach(() => vi.restoreAllMocks());

let nextIp = 1;

/** An API caller from an address of its own: no fetch metadata, an ordinary user agent. */
function apiCaller(patch: Partial<Caller> = {}): Caller {
  return {
    ip: `198.51.100.${nextIp++}`,
    host: 'botside.example',
    userAgent: 'curl/8.11.1',
    fetchSite: null,
    fetchMode: null,
    prefetch: false,
    referred: false,
    ...patch,
  };
}

/**
 * A runtime of its own over the tidewater fixture: its fetch counted, every store a memory
 * store on one fake clock that the limiter and the audits share.
 */
function auditRuntime(options: { gateSize?: number; now?: () => Date } = {}) {
  const gateSize = options.gateSize ?? RATE.concurrency;
  const clock = { now: START };
  const now = () => clock.now;
  const fixtureFetch = createFixtureFetch(server);
  const fetch = vi.fn<SafeFetch>((url, fetchOptions) =>
    fixtureFetch(url, fetchOptions),
  );
  const limiter = createRateLimiter(memoryStore({ now }), now);
  const gate = createConcurrencyGate(gateSize);
  const runtime = createRuntime(ENV, {
    fetch,
    cache: createReportCache(memoryStore({ now })),
    catalogs: createCatalogCache(memoryStore({ now })),
    limiter,
    gate,
    now: options.now ?? (() => new Date(clock.now)),
  });
  const hit = vi.spyOn(limiter, 'hit');
  const peek = vi.spyOn(runtime, 'peek');
  const ask = (rawUrl: string, caller: Caller) =>
    auditForCaller(runtime, { rawUrl, caller, env: ENV });
  const whole = () => freePlaces(gate) === gateSize;
  return { runtime, fetch, hit, peek, gate, ask, whole };
}

/** How many places of `gate` are free now (each taken and given back). */
function freePlaces(gate: ConcurrencyGate): number {
  const releases: (() => void)[] = [];
  for (;;) {
    const release = gate.tryEnter();
    if (release === null) break;
    releases.push(release);
  }
  for (const release of releases) release();
  return releases.length;
}

/** An audit that ends at once without a report, fetching nothing and caching nothing. */
const REFUSED_AUDIT = {
  result: {
    ok: false as const,
    error: { code: 'blocked-url' as const, message: 'stubbed' },
  },
  cache: 'miss' as const,
};

describe('auditForCaller', () => {
  it.each([
    ['an empty address', '', apiCaller(), 'invalid-url'],
    ['an address that is not a URL', 'not a url', apiCaller(), 'invalid-url'],
    ['a loopback address', 'http://127.0.0.1/', apiCaller(), 'blocked-url'],
    [
      "Botside's own report page",
      'https://botside.example/report?url=x',
      apiCaller(),
      'self-scan',
    ],
    [
      'the API of the host the request came to',
      'https://preview.botside.example/api/audit',
      apiCaller({ host: 'preview.botside.example' }),
      'self-scan',
    ],
    [
      "Botside's own bot",
      TIDEWATER,
      apiCaller({
        userAgent:
          'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)',
      }),
      'self-scan',
    ],
  ])(
    'refuses %s before it reads the cache or counts a scan',
    async (_label, rawUrl, caller, code) => {
      const { fetch, hit, peek, ask } = auditRuntime();
      const answer = await ask(rawUrl, caller);
      expect(answer).toMatchObject({ kind: 'refused', refusal: { code } });
      expect(fetch).not.toHaveBeenCalled();
      expect(peek).not.toHaveBeenCalled();
      expect(hit).not.toHaveBeenCalled();
    },
  );

  it('scans once, counting the client and the site, then answers every spelling from the cache', async () => {
    const { runtime, fetch, hit, ask, whole } = auditRuntime();
    const audit = vi.spyOn(runtime, 'audit');
    const caller = apiCaller();
    server.resetRequests();

    const first = await ask(TIDEWATER, caller);
    expect(first).toMatchObject({ kind: 'report', cache: 'miss' });
    expect(server.requests[0].path).toBe('/robots.txt');
    expect(audit).toHaveBeenCalledWith(TIDEWATER, {
      selfOrigins: ownOrigins(caller, ENV),
    });
    expect(hit.mock.calls.map(([key]) => key)).toEqual([
      `ip:${caller.ip}`,
      'host:tidewater.example',
    ]);
    expect(whole()).toBe(true);

    const report = first.kind === 'report' ? first.report : null;
    const requests = server.requests.length;
    fetch.mockClear();
    hit.mockClear();
    for (const spelling of [TIDEWATER, 'HTTPS://Tidewater.example/#x']) {
      expect(await ask(spelling, apiCaller())).toEqual({
        kind: 'report',
        report,
        cache: 'hit',
      });
    }
    expect(server.requests).toHaveLength(requests);
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('refuses as busy, counting nothing, when the gate is full', async () => {
    const { fetch, hit, ask, gate } = auditRuntime({ gateSize: 1 });
    // Another holder has taken the one place.
    const other = gate.tryEnter();
    expect(other).toBeTypeOf('function');
    expect(await ask(TIDEWATER, apiCaller())).toEqual({
      kind: 'refused',
      refusal: { code: 'busy', retryAfterSeconds: expect.any(Number) },
    });
    expect(hit).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    other?.();
  });

  it("refuses a client's eleventh scan", async () => {
    const { runtime, ask, whole } = auditRuntime();
    vi.spyOn(runtime, 'audit').mockResolvedValue(REFUSED_AUDIT);
    const caller = apiCaller();
    for (let n = 0; n < RATE.perIpScans; n++) {
      expect((await ask(`https://site-${n}.example/`, caller)).kind).toBe(
        'failed',
      );
    }
    expect(await ask('https://site-10.example/', caller)).toEqual({
      kind: 'refused',
      refusal: {
        code: 'rate-limited',
        scope: 'client',
        retryAfterSeconds: expect.any(Number),
      },
    });
    expect(whole()).toBe(true);
  });

  it("refuses a site's seventh scan, from seven addresses", async () => {
    const { runtime, ask } = auditRuntime();
    vi.spyOn(runtime, 'audit').mockResolvedValue(REFUSED_AUDIT);
    for (let n = 0; n < RATE.perHostScans; n++) {
      expect((await ask(TIDEWATER, apiCaller())).kind).toBe('failed');
    }
    expect(await ask(TIDEWATER, apiCaller())).toEqual({
      kind: 'refused',
      refusal: {
        code: 'rate-limited',
        scope: 'site',
        retryAfterSeconds: expect.any(Number),
      },
    });
  });

  it('passes on an error of the audit, and its cause, and frees the slot', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ask, whole } = auditRuntime({
      now: () => {
        throw new Error('broken clock');
      },
    });
    expect(await ask(TIDEWATER, apiCaller())).toEqual({
      kind: 'failed',
      error: { code: 'internal', message: 'The audit could not be completed.' },
      cause: 'Error: broken clock',
    });
    expect(whole()).toBe(true);
  });

  it('passes on a refusal of the audit without a cause', async () => {
    const { runtime, ask } = auditRuntime();
    vi.spyOn(runtime, 'audit').mockResolvedValue(REFUSED_AUDIT);
    expect(await ask(TIDEWATER, apiCaller())).toEqual({
      kind: 'failed',
      error: REFUSED_AUDIT.result.error,
    });
  });

  it('rejects when the cache read rejects', async () => {
    const { peek, hit, ask } = auditRuntime();
    const failure = new Error('store down');
    peek.mockRejectedValue(failure);
    await expect(ask(TIDEWATER, apiCaller())).rejects.toBe(failure);
    expect(hit).not.toHaveBeenCalled();
  });

  it('rejects when the audit rejects, and frees the slot', async () => {
    const { runtime, ask, whole } = auditRuntime();
    const failure = new Error('audit broke');
    vi.spyOn(runtime, 'audit').mockRejectedValue(failure);
    await expect(ask(TIDEWATER, apiCaller())).rejects.toBe(failure);
    expect(whole()).toBe(true);
  });
});
