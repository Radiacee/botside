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
} from '@/lib/http/rate-limit';
import type { SafeFetch } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import type { Caller } from './admission';
import { createRuntime } from './runtime';
import { decideScan, type ScanDecision } from './scan';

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

/** A caller that is the user's own navigation, from an address of its own. */
function navigation(patch: Partial<Caller> = {}): Caller {
  return {
    ip: `198.51.100.${nextIp++}`,
    host: 'botside.example',
    userAgent: 'Mozilla/5.0',
    fetchSite: 'same-origin',
    fetchMode: 'navigate',
    prefetch: false,
    referred: true,
    ...patch,
  };
}

/** Every caller that is not the user's own navigation (Review Focus 1). */
function strangers(): Caller[] {
  return [
    navigation({ fetchSite: null, fetchMode: null }),
    navigation({ fetchSite: 'none' }),
    navigation({ fetchSite: 'cross-site' }),
    navigation({ fetchSite: 'same-site' }),
    navigation({ fetchMode: 'cors' }),
    navigation({ fetchMode: 'no-cors' }),
    navigation({ prefetch: true }),
    navigation({ referred: false }),
  ];
}

/**
 * A runtime of its own over the fixture sites: its fetch counted, every store a memory store
 * on one fake clock that the limiter, the audits and the decisions share.
 */
function scanRuntime(gateSize: number = RATE.concurrency) {
  const clock = { now: START };
  const now = () => clock.now;
  const fixtureFetch = createFixtureFetch(server);
  const fetch = vi.fn<SafeFetch>((url, options) => fixtureFetch(url, options));
  const limiter = createRateLimiter(memoryStore({ now }), now);
  const gate = createConcurrencyGate(gateSize);
  const runtime = createRuntime(ENV, {
    fetch,
    cache: createReportCache(memoryStore({ now })),
    catalogs: createCatalogCache(memoryStore({ now })),
    limiter,
    gate,
    now: () => new Date(clock.now),
  });
  const hit = vi.spyOn(limiter, 'hit');
  const decide = (rawUrl: string, caller: Caller, rescan = false) =>
    decideScan(runtime, { rawUrl, rescan, caller, now, env: ENV });
  return { runtime, clock, fetch, hit, gate, decide };
}

/** The audit of a `scanning` decision, once it has settled. */
async function settled(decision: ScanDecision) {
  if (decision.kind !== 'scanning') {
    throw new Error(`expected scanning, got ${JSON.stringify(decision)}`);
  }
  return decision.audit.outcome;
}

describe('decideScan', () => {
  it('asks first, fetching nothing and counting nothing, for every caller that is not an own navigation', async () => {
    const { fetch, hit, decide } = scanRuntime();
    for (const caller of strangers()) {
      expect(await decide(TIDEWATER, caller)).toEqual({
        kind: 'ask',
        url: TIDEWATER,
      });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('scans for an own navigation, caches the report and frees the gate', async () => {
    const { runtime, gate, decide } = scanRuntime(1);
    const decision = await decide(TIDEWATER, navigation());
    expect(decision.kind).toBe('scanning');
    const outcome = await settled(decision);
    expect(outcome.result.ok).toBe(true);
    expect(await runtime.peek(TIDEWATER)).toEqual(
      outcome.result.ok ? outcome.result.report : null,
    );
    expect(gate.isFull()).toBe(false);
  });

  it('answers every caller from the cache once a report is there, by any spelling of the URL', async () => {
    const { runtime, fetch, decide } = scanRuntime();
    await settled(await decide(TIDEWATER, navigation()));
    const report = await runtime.peek(TIDEWATER);
    fetch.mockClear();

    for (const caller of [...strangers(), navigation()]) {
      expect(await decide(TIDEWATER, caller)).toEqual({
        kind: 'report',
        report,
        rescanWaitSeconds: null,
      });
    }
    for (const spelling of [
      'HTTPS://Tidewater.example/#x',
      'https://tidewater.example/?utm_source=x',
    ]) {
      expect(await decide(spelling, navigation())).toMatchObject({
        kind: 'report',
        report,
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the cached report until the re-scan cooldown is over', async () => {
    const { runtime, clock, fetch, decide } = scanRuntime();
    await settled(await decide(TIDEWATER, navigation()));
    const first = await runtime.peek(TIDEWATER);
    fetch.mockClear();

    clock.now = START + 30_000;
    expect(await decide(TIDEWATER, navigation(), true)).toEqual({
      kind: 'report',
      report: first,
      rescanWaitSeconds: 30,
    });
    for (const caller of strangers()) {
      expect(await decide(TIDEWATER, caller, true)).toEqual({
        kind: 'report',
        report: first,
        rescanWaitSeconds: null,
      });
    }
    expect(fetch).not.toHaveBeenCalled();

    clock.now = START + 60_000;
    const rescan = await decide(TIDEWATER, navigation(), true);
    expect(rescan.kind).toBe('scanning');
    await settled(rescan);
    const second = await runtime.peek(TIDEWATER);
    expect(Date.parse(second?.fetchedAt ?? '')).toBeGreaterThan(
      Date.parse(first?.fetchedAt ?? ''),
    );
  });

  it('runs one audit, counted once and in one gate place, for two navigations at once', async () => {
    const { gate, hit, decide } = scanRuntime();
    const enter = vi.spyOn(gate, 'tryEnter');
    const [one, two] = await Promise.all([
      decide(TIDEWATER, navigation()),
      decide(TIDEWATER, navigation()),
    ]);
    expect(one.kind).toBe('scanning');
    expect(two).toEqual(one);
    const keys = hit.mock.calls.map(([key]) => key);
    expect(keys.filter((key) => key.startsWith('ip:'))).toHaveLength(1);
    expect(keys.filter((key) => key.startsWith('host:'))).toHaveLength(1);
    expect(enter).toHaveBeenCalledTimes(1);
    await settled(one);
  });

  it('admits one of the callers waiting on a refused admission, and joins the others to it', async () => {
    const { runtime, hit, decide } = scanRuntime();
    const spent = navigation();
    for (let n = 0; n < RATE.perIpScans; n++) {
      await runtime.limiter.hit(
        `ip:${spent.ip}`,
        RATE.perIpScans,
        RATE.windowMs,
      );
    }
    hit.mockClear();

    const [first, second, third] = await Promise.all([
      decide(TIDEWATER, spent),
      decide(TIDEWATER, navigation()),
      decide(TIDEWATER, navigation()),
    ]);
    expect(first).toMatchObject({
      kind: 'refused',
      refusal: { code: 'rate-limited', scope: 'client' },
    });
    expect(second.kind).toBe('scanning');
    expect(third).toEqual(second);
    const keys = hit.mock.calls.map(([key]) => key);
    expect(keys.filter((key) => key.startsWith('host:'))).toEqual([
      'host:tidewater.example',
    ]);
    await settled(second);
  });

  it("refuses a client's eleventh scan", async () => {
    const { decide } = scanRuntime();
    const ip = '203.0.113.50';
    for (let n = 0; n < RATE.perIpScans; n++) {
      // Hosts the fixture map does not cover: their audits find no address and end at once.
      await settled(
        await decide(`https://site-${n}.example/`, navigation({ ip })),
      );
    }
    expect(
      await decide('https://site-10.example/', navigation({ ip })),
    ).toEqual({
      kind: 'refused',
      refusal: {
        code: 'rate-limited',
        scope: 'client',
        retryAfterSeconds: expect.any(Number),
      },
    });
  });

  it('refuses a scan when the gate is full, counting nothing', async () => {
    const { fetch, hit, decide } = scanRuntime(0);
    expect(await decide(TIDEWATER, navigation())).toEqual({
      kind: 'refused',
      refusal: { code: 'busy', retryAfterSeconds: expect.any(Number) },
    });
    expect(hit).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses its own bot and its own pages before it reads the cache', async () => {
    const { decide } = scanRuntime();
    await settled(await decide(TIDEWATER, navigation()));
    expect(
      await decide(
        TIDEWATER,
        navigation({
          userAgent:
            'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)',
        }),
      ),
    ).toEqual({
      kind: 'refused',
      refusal: { code: 'self-scan', reason: 'own-bot' },
    });
    expect(
      await decide(
        'https://preview.example/report?url=x',
        navigation({ host: 'preview.example' }),
      ),
    ).toEqual({
      kind: 'refused',
      refusal: { code: 'self-scan', reason: 'own-pages' },
    });
  });

  it('refuses as internal, and logs one line, when the cache read fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { runtime, decide } = scanRuntime();
    vi.spyOn(runtime, 'peek').mockRejectedValue(new Error('store down'));
    expect(await decide(TIDEWATER, navigation())).toEqual({
      kind: 'refused',
      refusal: { code: 'internal' },
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('scan-failed');
  });
});
