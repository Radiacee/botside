import { notFound } from 'next/navigation';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { toMarkdown } from '@/lib/report/to-markdown';
import { getRuntime } from '@/lib/server/runtime';
import { siteUrl } from '@/lib/site';
import type { AuditReport } from '@/lib/types';
import { makeReport } from '@/test/helpers/report';
import { GET } from './route';

/*
 * The export route against this process's runtime, with its cache stubbed. It answers from
 * the cache only: no test may see it audit, start an audit or count a scan.
 */

const ENDPOINT = 'http://127.0.0.1:3100/api/export';
const SCANNED = 'https://shop.example/products/a';
const runtime = getRuntime();

let peek: MockInstance<typeof runtime.peek>;
let audit: MockInstance<typeof runtime.audit>;
let start: MockInstance<typeof runtime.start>;
let hit: MockInstance<typeof runtime.limiter.hit>;

function reportOn(url: string): AuditReport {
  return { ...makeReport(), url };
}

beforeEach(() => {
  peek = vi.spyOn(runtime, 'peek').mockResolvedValue(null);
  audit = vi.spyOn(runtime, 'audit');
  start = vi.spyOn(runtime, 'start');
  hit = vi.spyOn(runtime.limiter, 'hit');
});

afterEach(() => {
  expect(audit).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(hit).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

/** GETs the route with the query `params` and the request headers `headers`. */
function get(
  params: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const query = new URLSearchParams(params).toString();
  return Promise.resolve(GET(new Request(`${ENDPOINT}?${query}`, { headers })));
}

async function problemOf(
  res: Response,
): Promise<{ code?: unknown; detail?: unknown }> {
  expect(res.headers.get('content-type')).toBe('application/problem+json');
  return res.json();
}

describe('GET /api/export', () => {
  it('refuses a request another site sent with 403 cross-site', async () => {
    peek.mockResolvedValue(reportOn(SCANNED));
    const res = await get(
      { url: SCANNED },
      { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' },
    );
    expect(res.status).toBe(403);
    expect((await problemOf(res)).code).toBe('cross-site');
    expect(peek).not.toHaveBeenCalled();
  });

  it('answers 400 invalid-request without a url', async () => {
    const res = await get({ platform: 'webflow' });
    expect(res.status).toBe(400);
    expect((await problemOf(res)).code).toBe('invalid-request');
    expect(peek).not.toHaveBeenCalled();
  });

  it('answers 400 invalid-url for an address the URL policy cannot read', async () => {
    const res = await get({ url: 'not a url at all' });
    expect(res.status).toBe(400);
    expect((await problemOf(res)).code).toBe('invalid-url');
    expect(peek).not.toHaveBeenCalled();
  });

  it('answers 400 blocked-url for an address the URL policy blocks', async () => {
    const res = await get({ url: 'http://127.0.0.1/' });
    expect(res.status).toBe(400);
    expect((await problemOf(res)).code).toBe('blocked-url');
    expect(peek).not.toHaveBeenCalled();
  });

  it('answers 404 not-found when no report is cached', async () => {
    const res = await get({ url: SCANNED });
    expect(res.status).toBe(404);
    expect(await problemOf(res)).toMatchObject({
      code: 'not-found',
      detail: 'No report is cached for this address. Scan it first.',
    });
    expect(peek).toHaveBeenCalledTimes(1);
  });

  it('answers a cached report as a Markdown attachment that is never stored', async () => {
    const report = reportOn(SCANNED);
    peek.mockResolvedValue(report);
    const res = await get({ url: SCANNED });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="botside-shop.example.md"',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(await res.text()).toBe(toMarkdown(report, { siteUrl: siteUrl() }));
  });

  it("writes the fixes for the platform asked for, and ignores one that is not a platform's id", async () => {
    const report = reportOn(SCANNED);
    peek.mockResolvedValue(report);
    const webflow = await get({ url: SCANNED, platform: 'webflow' });
    expect(await webflow.text()).toBe(
      toMarkdown(report, { platform: 'webflow', siteUrl: siteUrl() }),
    );
    const evil = await get({ url: SCANNED, platform: 'evil' });
    expect(await evil.text()).toBe(toMarkdown(report, { siteUrl: siteUrl() }));
  });

  it('names the file botside-report.md when the host is not plain', async () => {
    peek.mockResolvedValue(reportOn('https://{{7*7}}.example/'));
    const res = await get({ url: SCANNED });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="botside-report.md"',
    );
  });

  it('answers a generic 500 when the cache cannot be read, and logs one line', async () => {
    peek.mockRejectedValue(new Error('store exploded\nat line two'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await get({ url: SCANNED });
    expect(res.status).toBe(500);
    const body = await problemOf(res);
    expect(body.code).toBe('internal');
    expect(JSON.stringify(body)).not.toMatch(/exploded/);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).not.toContain('\n');
  });

  it('passes on a signal of Next.js rather than answering 500', async () => {
    let signal: unknown;
    try {
      notFound();
    } catch (error) {
      signal = error;
    }
    peek.mockRejectedValue(signal);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(get({ url: SCANNED })).rejects.toBe(signal);
    expect(logged).not.toHaveBeenCalled();
  });

  it('answers a same-origin request and a request without Fetch Metadata alike', async () => {
    peek.mockResolvedValue(reportOn(SCANNED));
    const same = await get(
      { url: SCANNED },
      { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' },
    );
    expect(same.status).toBe(200);
    const typed = await get({ url: SCANNED }, { 'sec-fetch-site': 'none' });
    expect(typed.status).toBe(200);
  });
});
