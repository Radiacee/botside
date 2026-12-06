import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { memoryStore } from '@/lib/cache/report-cache';
import { RATE } from '@/lib/config';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getRuntime } from '@/lib/server/runtime';
import type { AuditReport } from '@/lib/types';
import { POST } from './route';

/*
 * The route against this process's runtime, with its cache and audits stubbed: the answers
 * the e2e tests cannot reach without a hook in the app (a throw, an internal result, a full
 * gate, a chunked body) and the client-address fallbacks. Each test counts scans in a store
 * of its own on a fixed clock; the gate is the runtime's own.
 */

const ENDPOINT = 'http://127.0.0.1:3100/api/audit';
const runtime = getRuntime();

let peek: MockInstance<typeof runtime.peek>;
let audit: MockInstance<typeof runtime.audit>;
let hit: MockInstance<typeof runtime.limiter.hit>;
let logged: MockInstance<typeof console.error>;

// Only its URL is read here.
function reportOn(url: string): AuditReport {
  return { url } as unknown as AuditReport;
}

beforeEach(() => {
  // The scan counters' ten-minute windows never turn over in the middle of a test.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T12:00:30Z'));
  peek = vi.spyOn(runtime, 'peek').mockResolvedValue(null);
  audit = vi.spyOn(runtime, 'audit').mockImplementation(async (url) => ({
    result: { ok: true, report: reportOn(url) },
    cache: 'miss',
  }));
  hit = vi
    .spyOn(runtime.limiter, 'hit')
    .mockImplementation(createRateLimiter(memoryStore()).hit);
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Posts `{ url }` as JSON to the route, as a request to `endpoint`. */
function post(
  url: string,
  headers: Record<string, string> = {},
  endpoint = ENDPOINT,
): Promise<Response> {
  return POST(
    new Request(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ url }),
    }),
  );
}

async function codeOf(res: Response): Promise<unknown> {
  return ((await res.json()) as { code?: unknown }).code;
}

/** Takes every free slot of the runtime's gate; each entry releases one, or is null. */
function takeEverySlot(): ((() => void) | null)[] {
  return Array.from({ length: RATE.concurrency }, () =>
    runtime.gate.tryEnter(),
  );
}

/** How many of `count` scans of distinct sites from `ip` were audited (200). */
async function scansFrom(ip: string, count: number): Promise<number> {
  let audited = 0;
  for (let n = 0; n < count; n++) {
    const res = await post(`https://${ip.replaceAll('.', '-')}-${n}.example/`, {
      'x-forwarded-for': ip,
    });
    if (res.status === 200) audited += 1;
  }
  return audited;
}

describe('POST /api/audit', () => {
  describe('a failure Botside did not expect', () => {
    it('answers a generic 500 and logs one line, without the request body', async () => {
      peek.mockRejectedValue(new Error('store exploded\nat line two'));

      const res = await post('https://example.com/?marker=BODY-SENTINEL', {
        'x-forwarded-for': '192.0.2.1',
      });
      const text = await res.text();

      expect(res.status).toBe(500);
      expect(JSON.parse(text)).toMatchObject({
        code: 'internal',
        detail: 'The audit could not be completed.',
      });
      expect(text).not.toMatch(/exploded|line two|BODY-SENTINEL/);
      expect(logged).toHaveBeenCalledTimes(1);
      const line = String(logged.mock.calls[0][0]);
      expect(line).toMatch(/^POST \/api\/audit failed: /);
      expect(line).not.toContain('\n');
      expect(line).not.toContain('BODY-SENTINEL');
    });

    it('answers 500 to an audit that ended with an internal error', async () => {
      audit.mockResolvedValue({
        result: {
          ok: false,
          error: {
            code: 'internal',
            message: 'The audit could not be completed.',
          },
        },
        cache: 'miss',
      });

      const res = await post('https://internal.example/', {
        'x-forwarded-for': '192.0.2.2',
      });

      expect(res.status).toBe(500);
      expect(await codeOf(res)).toBe('internal');
      expect(logged).toHaveBeenCalledTimes(1);
    });

    it('logs the cause of an internal audit error, and only logs it', async () => {
      audit.mockResolvedValue({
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

      const res = await post('https://internal.example/', {
        'x-forwarded-for': '192.0.2.2',
      });

      expect(await res.text()).not.toContain('broken clock');
      expect(logged).toHaveBeenCalledTimes(1);
      expect(String(logged.mock.calls[0][0])).toBe(
        'POST /api/audit failed: "the audit ended with an internal error: Error: broken clock"',
      );
    });

    it('frees the audit slot of an audit that throws', async () => {
      audit.mockRejectedValue(new Error('audit exploded'));
      for (let n = 0; n <= RATE.concurrency; n++) {
        const res = await post(`https://throws-${n}.example/`, {
          'x-forwarded-for': '192.0.2.3',
        });
        expect(res.status).toBe(500);
      }

      const slots = takeEverySlot();
      for (const release of slots) release?.();
      expect(slots.every((release) => release !== null)).toBe(true);
    });
  });

  it('answers 400 with the code of any other refusal of the audit', async () => {
    audit.mockResolvedValue({
      result: {
        ok: false,
        error: { code: 'blocked-url', message: 'This URL cannot be audited.' },
      },
      cache: 'miss',
    });

    const res = await post('https://refused.example/', {
      'x-forwarded-for': '192.0.2.5',
    });

    expect(res.status).toBe(400);
    expect(await codeOf(res)).toBe('blocked-url');
    expect(logged).not.toHaveBeenCalled();
  });

  describe('with every audit slot taken', () => {
    it('answers 503 busy with Retry-After: 5, before counting the scan', async () => {
      const slots = takeEverySlot();
      let res: Response;
      try {
        res = await post('https://busy.example/', {
          'x-forwarded-for': '192.0.2.4',
        });
      } finally {
        for (const release of slots) release?.();
      }

      expect(res.status).toBe(503);
      expect(res.headers.get('retry-after')).toBe('5');
      expect(await codeOf(res)).toBe('busy');
      expect(hit).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    });

    it('leaves the client and the site their whole budgets', async () => {
      const slots = takeEverySlot();
      try {
        for (let n = 0; n < 3; n++) {
          const res = await post('https://busy.example/', {
            'x-forwarded-for': '192.0.2.4',
          });
          expect(res.status).toBe(503);
        }
      } finally {
        for (const release of slots) release?.();
      }

      expect(await scansFrom('192.0.2.4', RATE.perIpScans + 1)).toBe(
        RATE.perIpScans,
      );
      let siteScans = 0;
      for (let n = 0; n <= RATE.perHostScans; n++) {
        const res = await post(`https://busy.example/?n=${n}`, {
          'x-forwarded-for': `198.51.100.${n}`,
        });
        if (res.status === 200) siteScans += 1;
      }
      expect(siteScans).toBe(RATE.perHostScans);
    });
  });

  describe('a scan of Botside itself', () => {
    it('is refused on the origin the request came to, under either scheme', async () => {
      const endpoint = 'https://preview.example/api/audit';
      for (const url of [
        'https://preview.example/api/audit',
        'http://preview.example/report?url=https://example.com/',
      ]) {
        const res = await post(
          url,
          { 'x-forwarded-for': '192.0.2.6' },
          endpoint,
        );
        expect(res.status).toBe(400);
        expect(await codeOf(res)).toBe('self-scan');
      }
      expect(hit).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    });

    it("is refused on siteUrl(), Botside's public origin", async () => {
      vi.stubEnv('BOTSIDE_SITE_URL', 'https://botside.example');

      const own = await post('https://botside.example/report', {
        'x-forwarded-for': '192.0.2.7',
      });
      expect(own.status).toBe(400);
      expect(await codeOf(own)).toBe('self-scan');
      expect(audit).not.toHaveBeenCalled();

      // A page that only starts like the report page is audited.
      const lookalike = await post('https://botside.example/reports', {
        'x-forwarded-for': '192.0.2.7',
      });
      expect(lookalike.status).toBe(200);
    });
  });

  describe('the client address that scans are counted for', () => {
    it('is x-real-ip when the first x-forwarded-for entry is empty', async () => {
      for (let n = 0; n < RATE.perIpScans; n++) {
        const res = await post(`https://real-ip-${n}.example/`, {
          'x-real-ip': ' 192.0.2.99 ',
        });
        expect(res.status).toBe(200);
      }

      const refused = await post('https://real-ip-x.example/', {
        'x-forwarded-for': ' , 10.0.0.1',
        'x-real-ip': '192.0.2.99',
      });
      expect(refused.status).toBe(429);
      expect(await codeOf(refused)).toBe('rate-limited');
      const other = await post('https://real-ip-x.example/', {
        'x-real-ip': '192.0.2.98',
      });
      expect(other.status).toBe(200);
    });

    it('is one shared `unknown` bucket for clients that send neither header', async () => {
      for (let n = 0; n < RATE.perIpScans; n++) {
        expect((await post(`https://anonymous-${n}.example/`)).status).toBe(
          200,
        );
      }

      const refused = await post('https://anonymous-x.example/');
      expect(refused.status).toBe(429);
      expect(await codeOf(refused)).toBe('rate-limited');
      expect(hit).toHaveBeenLastCalledWith(
        'ip:unknown',
        RATE.perIpScans,
        RATE.windowMs,
      );
    });
  });

  it('refuses a chunked body over 8 KB with 413, before reading it all', async () => {
    const encoder = new TextEncoder();
    // No content-length: the route counts the bytes as they come. The second chunk passes
    // 8 KB, so the third is never asked for.
    const chunks = [
      `{"url":"https://example.com/?q=${'a'.repeat(5000)}`,
      'b'.repeat(5000),
      `${'c'.repeat(5000)}"}`,
    ];
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          const chunk = chunks[pulled];
          pulled += 1;
          if (chunk === undefined) controller.close();
          else controller.enqueue(encoder.encode(chunk));
        },
      },
      { highWaterMark: 0 },
    );

    const res = await POST(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        duplex: 'half',
      } as RequestInit),
    );

    expect(res.status).toBe(413);
    expect(await codeOf(res)).toBe('invalid-request');
    expect(pulled).toBe(2);
    expect(audit).not.toHaveBeenCalled();
  });
});
