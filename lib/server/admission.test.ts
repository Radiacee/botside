import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '@/lib/cache/report-cache';
import { RATE } from '@/lib/config';
import {
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
} from '@/lib/http/rate-limit';
import {
  BUSY_RETRY_AFTER_SECONDS,
  callerFrom,
  isCrossSite,
  isOwnNavigation,
  ownOrigins,
  rescanWaitSeconds,
  resolveTarget,
  takeSlot,
  type Caller,
} from './admission';

/** A caller with no headers but those `patch` sets. */
function caller(patch: Partial<Caller> = {}): Caller {
  return {
    ip: '198.51.100.9',
    host: null,
    userAgent: 'Mozilla/5.0',
    fetchSite: null,
    fetchMode: null,
    prefetch: false,
    referred: false,
    ...patch,
  };
}

describe('callerFrom', () => {
  const from = (headers: Record<string, string>, requestUrl?: string) =>
    callerFrom(new Headers(headers), requestUrl);

  it('takes the first x-forwarded-for entry as the address', () => {
    expect(from({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }).ip).toBe(
      '203.0.113.7',
    );
  });

  it('falls back to x-real-ip, then to unknown', () => {
    expect(from({ 'x-real-ip': '203.0.113.8' }).ip).toBe('203.0.113.8');
    expect(from({}).ip).toBe('unknown');
  });

  it('takes the host in lower case, without its port', () => {
    expect(from({ host: 'Botside.example:3100' }).host).toBe('botside.example');
  });

  it('prefers x-forwarded-host to host', () => {
    expect(
      from({ 'x-forwarded-host': 'preview.example', host: 'internal:3000' })
        .host,
    ).toBe('preview.example');
  });

  it('prefers the request URL to any header', () => {
    expect(
      from(
        { 'x-forwarded-host': 'preview.example', host: 'internal:3000' },
        'https://b.example/api/audit',
      ).host,
    ).toBe('b.example');
  });

  it('has no host without a host header or a URL', () => {
    expect(from({}).host).toBeNull();
  });

  it('reads the Fetch Metadata', () => {
    expect(
      from({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' }),
    ).toMatchObject({ fetchSite: 'same-origin', fetchMode: 'navigate' });
    expect(from({})).toMatchObject({ fetchSite: null, fetchMode: null });
  });

  it('sees a prefetch in Sec-Purpose or Purpose', () => {
    expect(from({ 'sec-purpose': 'prefetch;prerender' }).prefetch).toBe(true);
    expect(from({ purpose: 'prefetch' }).prefetch).toBe(true);
    expect(from({}).prefetch).toBe(false);
  });

  it('sees whether a Referer was sent', () => {
    expect(from({ referer: 'https://botside.example/report' }).referred).toBe(
      true,
    );
    expect(from({}).referred).toBe(false);
    expect(from({ referer: '' }).referred).toBe(false);
  });

  it('has an empty user agent when there is none', () => {
    expect(from({}).userAgent).toBe('');
    expect(from({ 'user-agent': 'Probe/1.0' }).userAgent).toBe('Probe/1.0');
  });
});

describe('isCrossSite', () => {
  it('is true only when a browser says the request came from another site', () => {
    expect(isCrossSite(caller({ fetchSite: 'cross-site' }))).toBe(true);
    expect(isCrossSite(caller({ fetchSite: 'same-site' }))).toBe(true);
    expect(isCrossSite(caller({ fetchSite: 'same-origin' }))).toBe(false);
    expect(isCrossSite(caller({ fetchSite: 'none' }))).toBe(false);
    expect(isCrossSite(caller({ fetchSite: null }))).toBe(false);
  });
});

describe('isOwnNavigation', () => {
  it('is true only for a referred same-origin navigation that is not a prefetch', () => {
    for (const fetchSite of ['same-origin', 'none']) {
      for (const fetchMode of ['navigate', 'cors']) {
        for (const prefetch of [false, true]) {
          for (const referred of [false, true]) {
            expect(
              isOwnNavigation(
                caller({ fetchSite, fetchMode, prefetch, referred }),
              ),
            ).toBe(
              fetchSite === 'same-origin' &&
                fetchMode === 'navigate' &&
                !prefetch &&
                referred,
            );
          }
        }
      }
    }
    expect(
      isOwnNavigation(caller({ fetchMode: 'navigate', referred: true })),
    ).toBe(false);
  });
});

describe('ownOrigins', () => {
  const env = { BOTSIDE_SITE_URL: 'https://botside.example' };

  it("is the environment's origins, then the request's host", () => {
    expect(ownOrigins(caller({ host: 'preview.example' }), env)).toEqual([
      'https://botside.example',
      'https://preview.example',
    ]);
  });

  it("is the environment's origins alone without a host", () => {
    expect(ownOrigins(caller(), env)).toEqual(['https://botside.example']);
  });
});

describe('resolveTarget', () => {
  const env = {
    BOTSIDE_SITE_URL: 'https://botside.example',
    VERCEL_URL: 'botside-abc.vercel.app',
    VERCEL_BRANCH_URL: 'botside-git-x.vercel.app',
  };
  const resolve = (raw: string, who: Caller = caller()) =>
    resolveTarget(raw, who, env);

  it('refuses what the URL policy refuses, with its reason', () => {
    expect(resolve('')).toEqual({
      ok: false,
      refusal: { code: 'invalid-url', reason: 'not a valid URL' },
    });
    expect(resolve('not a url')).toEqual({
      ok: false,
      refusal: { code: 'invalid-url', reason: expect.any(String) },
    });
    for (const raw of ['http://127.0.0.1/', 'https://example.com:8443/']) {
      expect(resolve(raw)).toEqual({
        ok: false,
        refusal: { code: 'blocked-url', reason: expect.any(String) },
      });
    }
  });

  it("refuses Botside's own report pages and API on every origin of its environment", () => {
    for (const raw of [
      'https://botside.example/report?url=x',
      'https://botside.example/api/audit',
      'https://botside-abc.vercel.app/report',
      'https://botside-git-x.vercel.app/api/x',
    ]) {
      expect(resolve(raw)).toEqual({
        ok: false,
        refusal: { code: 'self-scan', reason: 'own-pages' },
      });
    }
  });

  it('refuses the report pages and API of the host the request came in on', () => {
    expect(
      resolve(
        'https://preview.example/api/audit',
        caller({ host: 'preview.example' }),
      ),
    ).toEqual({
      ok: false,
      refusal: { code: 'self-scan', reason: 'own-pages' },
    });
  });

  it("accepts Botside's other pages", () => {
    for (const raw of [
      'https://botside.example/',
      'https://botside.example/bot',
    ]) {
      expect(resolve(raw)).toMatchObject({ ok: true, url: raw });
    }
  });

  it("refuses a request from Botside's own bot", () => {
    expect(
      resolve(
        'https://tidewater.example/',
        caller({
          userAgent:
            'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)',
        }),
      ),
    ).toEqual({ ok: false, refusal: { code: 'self-scan', reason: 'own-bot' } });
  });

  it('accepts a URL as normalised', () => {
    const target = resolve('Tidewater.example/?utm_source=x#top');
    expect(target).toMatchObject({
      ok: true,
      url: 'https://tidewater.example/',
    });
    expect(target.ok && target.parsed.hostname).toBe('tidewater.example');
  });
});

describe('takeSlot', () => {
  const HOST = 'tidewater.example';

  /** A runtime's limits over a store of their own, on a clock that stays mid-window. */
  function limits(gate: ConcurrencyGate = createConcurrencyGate(2)) {
    const now = () => Date.parse('2026-12-06T12:05:00Z');
    return {
      limiter: createRateLimiter(memoryStore({ now }), now),
      gate,
    };
  }

  it('refuses a full gate as busy, without counting a scan', async () => {
    const runtime = limits(createConcurrencyGate(0));
    const hit = vi.spyOn(runtime.limiter, 'hit');
    expect(await takeSlot(runtime, caller(), HOST)).toEqual({
      ok: false,
      refusal: { code: 'busy', retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS },
    });
    expect(hit).not.toHaveBeenCalled();
  });

  it("refuses a client's eleventh scan, without counting it against the site", async () => {
    const runtime = limits(createConcurrencyGate(20));
    const who = caller({ ip: '198.51.100.10' });
    for (let n = 0; n < RATE.perIpScans; n++) {
      const slot = await takeSlot(runtime, who, `site-${n}.example`);
      expect(slot.ok).toBe(true);
      // One scan at a time, so the address never meets its cap of scans at once.
      if (slot.ok) slot.release();
    }
    const hit = vi.spyOn(runtime.limiter, 'hit');
    const refused = await takeSlot(runtime, who, 'site-10.example');
    expect(refused).toEqual({
      ok: false,
      refusal: {
        code: 'rate-limited',
        scope: 'client',
        retryAfterSeconds: expect.any(Number),
      },
    });
    const wait =
      !refused.ok && 'retryAfterSeconds' in refused.refusal
        ? refused.refusal.retryAfterSeconds
        : 0;
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
    expect(hit.mock.calls.map(([key]) => key)).toEqual(['ip:198.51.100.10']);
  });

  it("refuses a site's seventh scan", async () => {
    const runtime = limits(createConcurrencyGate(20));
    for (let n = 0; n < RATE.perHostScans; n++) {
      const slot = await takeSlot(
        runtime,
        caller({ ip: `192.0.2.${n}` }),
        HOST,
      );
      expect(slot.ok).toBe(true);
    }
    expect(
      await takeSlot(runtime, caller({ ip: '192.0.2.99' }), HOST),
    ).toMatchObject({
      ok: false,
      refusal: { code: 'rate-limited', scope: 'site' },
    });
  });

  it('takes a gate place that its release gives back, once', async () => {
    const runtime = limits(createConcurrencyGate(1));
    const slot = await takeSlot(runtime, caller(), HOST);
    expect(slot.ok).toBe(true);
    expect(runtime.gate.isFull()).toBe(true);
    if (!slot.ok) return;
    slot.release();
    expect(runtime.gate.isFull()).toBe(false);
    const other = runtime.gate.tryEnter();
    slot.release();
    expect(runtime.gate.isFull()).toBe(true);
    other?.();
  });

  it('refuses as busy when the last place goes while the limits are counted', async () => {
    let full = false;
    const gate: ConcurrencyGate = {
      isFull: () => full,
      holds: () => 0,
      tryEnter: () => {
        full = true;
        return null;
      },
    };
    expect(await takeSlot(limits(gate), caller(), HOST)).toEqual({
      ok: false,
      refusal: { code: 'busy', retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS },
    });
  });

  it("refuses as the client's limit when the address's last place goes while the limits are counted", async () => {
    const gate: ConcurrencyGate = {
      isFull: () => false,
      holds: () => 0,
      tryEnter: () => null,
    };
    const runtime = limits(gate);
    const hit = vi.spyOn(runtime.limiter, 'hit');
    expect(await takeSlot(runtime, caller(), HOST)).toEqual({
      ok: false,
      refusal: {
        code: 'rate-limited',
        scope: 'client',
        retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS,
      },
    });
    // Its scans count, as they do when the gate fills meanwhile.
    expect(hit).toHaveBeenCalledTimes(2);
  });

  it('refuses as internal, and logs one line, when the limits cannot be counted', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runtime = limits();
    vi.spyOn(runtime.limiter, 'hit').mockRejectedValue(new Error('store down'));
    expect(await takeSlot(runtime, caller(), HOST)).toEqual({
      ok: false,
      refusal: { code: 'internal' },
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain('slot-failed');
    log.mockRestore();
  });

  it("counts the client's address and the host, through the runtime it is given", async () => {
    const runtime = limits();
    const hit = vi.spyOn(runtime.limiter, 'hit');
    const enter = vi.spyOn(runtime.gate, 'tryEnter');
    await takeSlot(runtime, caller({ ip: '198.51.100.11' }), HOST);
    expect(hit.mock.calls).toEqual([
      ['ip:198.51.100.11', RATE.perIpScans, RATE.windowMs],
      [`host:${HOST}`, RATE.perHostScans, RATE.windowMs],
    ]);
    expect(enter).toHaveBeenCalledTimes(1);
  });
});

describe('takeSlot, one address', () => {
  const HOST = 'tidewater.example';
  const CLIENT_LIMITED = {
    ok: false,
    refusal: {
      code: 'rate-limited',
      scope: 'client',
      retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS,
    },
  };

  /** Limits over a store of their own, with a gate of four places and two for one key. */
  function limits() {
    const now = () => Date.parse('2026-12-06T12:05:00Z');
    return {
      limiter: createRateLimiter(memoryStore({ now }), now),
      gate: createConcurrencyGate(4, 2),
    };
  }

  async function slotOf(
    runtime: ReturnType<typeof limits>,
    who: Caller,
    host = HOST,
  ): Promise<() => void> {
    const slot = await takeSlot(runtime, who, host);
    expect(slot.ok).toBe(true);
    return slot.ok ? () => slot.release() : () => {};
  }

  it('gives one address two slots', async () => {
    const runtime = limits();
    const who = caller({ ip: '198.51.100.21' });
    await slotOf(runtime, who, 'a.example');
    await slotOf(runtime, who, 'b.example');
  });

  it('a third scan at once from one address is refused, and costs nothing', async () => {
    const runtime = limits();
    const who = caller({ ip: '198.51.100.22' });
    await slotOf(runtime, who, 'a.example');
    await slotOf(runtime, who, 'b.example');
    const hit = vi.spyOn(runtime.limiter, 'hit');
    expect(await takeSlot(runtime, who, 'c.example')).toEqual(CLIENT_LIMITED);
    expect(hit).not.toHaveBeenCalled();
  });

  it('still gives another address a slot', async () => {
    const runtime = limits();
    const who = caller({ ip: '198.51.100.23' });
    await slotOf(runtime, who, 'a.example');
    await slotOf(runtime, who, 'b.example');
    await slotOf(runtime, caller({ ip: '198.51.100.24' }), 'c.example');
  });

  it('gives the address a slot again after one release', async () => {
    const runtime = limits();
    const who = caller({ ip: '198.51.100.25' });
    const first = await slotOf(runtime, who, 'a.example');
    await slotOf(runtime, who, 'b.example');
    first();
    await slotOf(runtime, who, 'c.example');
  });

  it('answers busy first when the gate is full', async () => {
    const runtime = limits();
    const who = caller({ ip: '198.51.100.26' });
    await slotOf(runtime, who, 'a.example');
    await slotOf(runtime, who, 'b.example');
    await slotOf(runtime, caller({ ip: '198.51.100.27' }), 'c.example');
    await slotOf(runtime, caller({ ip: '198.51.100.28' }), 'd.example');
    expect(await takeSlot(runtime, who, 'e.example')).toEqual({
      ok: false,
      refusal: { code: 'busy', retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS },
    });
  });

  it('asks the gate about a hash of the address, never the address', async () => {
    const runtime = limits();
    const enter = vi.spyOn(runtime.gate, 'tryEnter');
    const holds = vi.spyOn(runtime.gate, 'holds');
    await slotOf(runtime, caller({ ip: '198.51.100.29' }));
    const keys = [...enter.mock.calls, ...holds.mock.calls].map(([key]) => key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(key).not.toContain('198.51.100.29');
    }
  });

  it('lets callers without a forwarded address share the cap', async () => {
    const runtime = limits();
    const unknown = callerFrom(new Headers({}));
    await slotOf(runtime, unknown, 'a.example');
    await slotOf(runtime, callerFrom(new Headers({})), 'b.example');
    expect(
      await takeSlot(runtime, callerFrom(new Headers({})), 'c.example'),
    ).toEqual(CLIENT_LIMITED);
  });
});

describe('rescanWaitSeconds', () => {
  const SCANNED = '2026-12-06T10:00:00.000Z';
  const at = (time: string) => rescanWaitSeconds(SCANNED, Date.parse(time));

  it('counts down the whole seconds left of the cooldown', () => {
    expect(at('2026-12-06T10:00:00.000Z')).toBe(60);
    expect(at('2026-12-06T10:00:30.000Z')).toBe(30);
    expect(at('2026-12-06T10:00:59.500Z')).toBe(1);
    expect(at('2026-12-06T10:01:00.000Z')).toBe(0);
    expect(at('2026-12-06T11:00:00.000Z')).toBe(0);
  });

  it('is the whole cooldown for a clock before the scan', () => {
    expect(at('2026-12-06T09:59:00.000Z')).toBe(60);
  });

  it('is 0 for a time it cannot read', () => {
    expect(rescanWaitSeconds('not a date', Date.now())).toBe(0);
  });
});
