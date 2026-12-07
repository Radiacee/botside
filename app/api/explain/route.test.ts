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
import type { StoredSummary } from '@/lib/cache/summary-cache';
import { explainFacts } from '@/lib/explain/facts';
import { fallbackSummary } from '@/lib/explain/fallback';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getRuntime } from '@/lib/server/runtime';
import { BOT_TOKEN } from '@/lib/site';
import type { AuditReport } from '@/lib/types';
import { makeReport } from '@/test/helpers/report';
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from './route';

/*
 * The explain route against this process's runtime, with its report cache, its summary cache
 * and its counters stubbed per test. The app has no model (BOTSIDE_AI_MODEL is `none` in every
 * test, rule A6), so a summary is the deterministic text.
 */

const ENDPOINT = 'http://127.0.0.1:3100/api/explain';
const runtime = getRuntime();

let report: AuditReport;
let summaries: Map<string, StoredSummary>;
let peek: MockInstance<typeof runtime.peek>;
let summaryGet: MockInstance<typeof runtime.summaries.get>;
let summarySet: MockInstance<typeof runtime.summaries.set>;
let fetch: MockInstance<typeof runtime.fetch>;
let hit: MockInstance<typeof runtime.limiter.hit>;

beforeEach(() => {
  vi.stubEnv('BOTSIDE_AI_SUMMARY', '1');
  vi.stubEnv('BOTSIDE_AI_MODEL', 'none');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T12:00:30Z'));
  report = makeReport();
  summaries = new Map();
  peek = vi.spyOn(runtime, 'peek').mockResolvedValue(null);
  summaryGet = vi
    .spyOn(runtime.summaries, 'get')
    .mockImplementation(async ({ url, fetchedAt }) => {
      const stored = summaries.get(url);
      return stored?.fetchedAt === fetchedAt ? stored : null;
    });
  summarySet = vi
    .spyOn(runtime.summaries, 'set')
    .mockImplementation(async (summary) => {
      summaries.set(summary.url, summary);
    });
  fetch = vi
    .spyOn(runtime, 'fetch')
    .mockRejectedValue(new Error('a summary never fetches'));
  hit = vi
    .spyOn(runtime.limiter, 'hit')
    .mockImplementation(createRateLimiter(memoryStore()).hit);
});

afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Body = 'json' | 'form';

/** Posts `fields` to the route as JSON or as a form. */
function post(
  as: Body,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  return POST(
    new Request(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type':
          as === 'json'
            ? 'application/json'
            : 'application/x-www-form-urlencoded',
        ...headers,
      },
      body:
        as === 'json'
          ? JSON.stringify(fields)
          : new URLSearchParams(fields).toString(),
    }),
  );
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

/** The location of a 303, as the browser reads it. */
function locationOf(res: Response): URL {
  expect(res.status).toBe(303);
  const location = res.headers.get('location') ?? '';
  expect(location.startsWith('/report?url=')).toBe(true);
  expect(location.endsWith('#summary')).toBe(true);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('x-robots-tag')).toBe('noindex');
  return new URL(location, 'https://botside.example');
}

const FALLBACK = () => fallbackSummary(explainFacts(report));

describe('POST /api/explain', () => {
  for (const as of ['json', 'form'] as const) {
    describe(`with a ${as} body`, () => {
      it('refuses a request from another site with 403', async () => {
        const res = await post(
          as,
          { url: report.url },
          { 'sec-fetch-site': 'cross-site' },
        );
        expect(res.status).toBe(403);
        expect((await json(res)).code).toBe('cross-site');
        expect(peek).not.toHaveBeenCalled();
      });

      it('answers 404 when the summary is off, reading nothing', async () => {
        vi.stubEnv('BOTSIDE_AI_SUMMARY', '');
        const res = await post(as, { url: report.url });
        expect(res.status).toBe(404);
        expect(await json(res)).toMatchObject({
          code: 'not-found',
          detail: 'The summary is not turned on for this deployment.',
        });
        expect(peek).not.toHaveBeenCalled();
        expect(summaryGet).not.toHaveBeenCalled();
        expect(hit).not.toHaveBeenCalled();
      });

      it('answers 404 when off before the body is read: a 9 KB body is 404, not 413', async () => {
        vi.stubEnv('BOTSIDE_AI_SUMMARY', '');
        const res = await post(as, {
          url: `${report.url}?q=${'a'.repeat(9000)}`,
        });
        expect(res.status).toBe(404);
      });

      it('refuses a body over 8 KB with 413', async () => {
        const res = await post(as, {
          url: `${report.url}?q=${'a'.repeat(9000)}`,
        });
        expect(res.status).toBe(413);
        expect((await json(res)).code).toBe('invalid-request');
        expect(peek).not.toHaveBeenCalled();
      });

      it('refuses a body without a url with 400', async () => {
        const res = await post(as, { platform: 'shopify' });
        expect(res.status).toBe(400);
        expect((await json(res)).code).toBe('invalid-request');
        expect(peek).not.toHaveBeenCalled();
      });

      it('refuses what resolveTarget refuses with 400 and its message', async () => {
        const blocked = await post(as, { url: 'http://127.0.0.1/' });
        expect(blocked.status).toBe(400);
        expect((await json(blocked)).code).toBe('blocked-url');
        const own = await post(
          as,
          { url: report.url },
          { 'user-agent': `Mozilla/5.0 (${BOT_TOKEN}/1.0)` },
        );
        expect(own.status).toBe(400);
        expect(await json(own)).toMatchObject({
          code: 'self-scan',
          detail: 'A request from BotsideBot cannot start an audit.',
        });
        expect(peek).not.toHaveBeenCalled();
        expect(hit).not.toHaveBeenCalled();
      });
    });
  }

  it('refuses a body that is neither JSON nor a form with 415', async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: report.url,
      }),
    );
    expect(res.status).toBe(415);
    expect(await json(res)).toMatchObject({
      code: 'invalid-request',
      detail:
        'Send the request body as application/json or application/x-www-form-urlencoded.',
    });
  });

  it('refuses JSON that is not an object with a url string with 400', async () => {
    for (const body of ['not json', '[]', '{"url":1}']) {
      const res = await POST(
        new Request(ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }),
      );
      expect(res.status, body).toBe(400);
    }
  });

  it('JSON: answers 404 for an address without a report', async () => {
    const res = await post('json', { url: report.url });
    expect(res.status).toBe(404);
    expect(await json(res)).toMatchObject({
      code: 'not-found',
      detail: 'No report is cached for this address. Scan it first.',
    });
    expect(hit).not.toHaveBeenCalled();
  });

  it('form: sends an address without a report back to it with no-report', async () => {
    const location = locationOf(
      await post('form', { url: 'HTTPS://Healthy.example', platform: 'nope' }),
    );
    expect(location.searchParams.get('url')).toBe(report.url);
    expect(location.searchParams.get('summary')).toBe('no-report');
    expect(location.searchParams.has('platform')).toBe(false);
    expect(hit).not.toHaveBeenCalled();
  });

  it('JSON: writes the summary, then answers it from the cache', async () => {
    peek.mockResolvedValue(report);
    const res = await post('json', { url: report.url });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('x-botside-cache')).toBe('miss');
    const body = {
      ok: true,
      url: report.url,
      scannedAt: report.fetchedAt,
      summary: { text: FALLBACK(), source: 'fallback', model: null },
    };
    expect(await json(res)).toEqual(body);
    expect(summarySet).toHaveBeenCalledTimes(1);

    const again = await post('json', { url: report.url });
    expect(again.headers.get('x-botside-cache')).toBe('hit');
    expect(await json(again)).toEqual(body);
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('form: writes the summary and sends the browser to it, keeping a known platform', async () => {
    peek.mockResolvedValue(report);
    for (const platform of [
      'shopify',
      'wordpress',
      'webflow',
      'nextjs',
      'html',
    ]) {
      const location = locationOf(
        await post('form', { url: report.url, platform }),
      );
      expect(location.searchParams.get('url')).toBe(report.url);
      expect(location.searchParams.get('platform')).toBe(platform);
      expect(location.searchParams.has('summary')).toBe(false);
    }
    const location = locationOf(
      await post('form', { url: report.url, platform: '<script>' }),
    );
    expect(location.searchParams.has('platform')).toBe(false);
    expect(summarySet).toHaveBeenCalledTimes(1);
    expect(summaries.get(report.url)?.text).toBe(FALLBACK());
  });

  it('JSON: answers 429 with Retry-After in whole seconds over the limit', async () => {
    peek.mockResolvedValue(report);
    hit.mockResolvedValue({ allowed: false, retryAfterSeconds: 120 });
    const res = await post('json', { url: report.url });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('120');
    expect((await json(res)).code).toBe('rate-limited');
    expect(summarySet).not.toHaveBeenCalled();
  });

  it('form: sends the browser back with rate-limited over the limit', async () => {
    peek.mockResolvedValue(report);
    hit.mockResolvedValue({ allowed: false, retryAfterSeconds: 120 });
    const location = locationOf(
      await post('form', { url: report.url, platform: 'shopify' }),
    );
    expect(location.searchParams.get('summary')).toBe('rate-limited');
    expect(location.searchParams.get('platform')).toBe('shopify');
    expect(summarySet).not.toHaveBeenCalled();
  });

  it('a summary being written answers a second request once it is written', async () => {
    peek.mockResolvedValue(report);
    summarySet.mockImplementation(async (summary) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      summaries.set(summary.url, summary);
    });
    const [json1, form] = await Promise.all([
      post('json', { url: report.url }),
      post('form', { url: report.url }),
    ]);
    expect(json1.headers.get('x-botside-cache')).toBe('miss');
    locationOf(form);
    expect(summarySet).toHaveBeenCalledTimes(1);
    const [again, json2] = await Promise.all([
      post('json', { url: report.url }),
      post('json', { url: report.url }),
    ]);
    expect(again.headers.get('x-botside-cache')).toBe('hit');
    expect(json2.headers.get('x-botside-cache')).toBe('hit');
  });

  it('two JSON requests at once: one writes, the other waits for it', async () => {
    peek.mockResolvedValue(report);
    summarySet.mockImplementation(async (summary) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      summaries.set(summary.url, summary);
    });
    const answers = await Promise.all([
      post('json', { url: report.url }),
      post('json', { url: report.url }),
    ]);
    expect(answers.map((res) => res.headers.get('x-botside-cache'))).toEqual([
      'miss',
      'hit',
    ]);
    const bodies = await Promise.all(answers.map(json));
    expect(bodies[1]).toEqual(bodies[0]);
    expect(summarySet).toHaveBeenCalledTimes(1);
  });

  it('logs a failure on one line and answers 500 without its cause', async () => {
    peek.mockRejectedValue(new Error('store exploded\nat line 2'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post('json', { url: report.url });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ code: 'internal' });
    expect(text).not.toContain('exploded');
    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as unknown[];
    expect(typeof line).toBe('string');
    expect(line as string).toMatch(/^POST \/api\/explain failed: /);
    expect(line as string).not.toContain('\n');
    expect(line as string).toContain('exploded');
  });

  it('answers 405 with Allow: POST to every other method', async () => {
    for (const handler of [GET, HEAD, PUT, PATCH, DELETE, OPTIONS]) {
      const res = handler();
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });
});
