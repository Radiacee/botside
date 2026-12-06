import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test';
import type { CheckId } from '@/lib/ids';
import type { AuditReport, Status } from '@/lib/types';
import { RATE } from '../../lib/config';

const API = '/api/audit';
// The control server that `pnpm fixtures` starts beside the fixture sites.
const CONTROL = 'http://127.0.0.1:4199';
const TIDEWATER = 'https://tidewater.example/';
const BOT_USER_AGENT =
  'Mozilla/5.0 (compatible; BotsideBot/1.0; +http://127.0.0.1:3100/bot)';
// This run's own value of the `run` query parameter (see below).
const RUN = randomBytes(4).toString('hex');

// Every test calls from client addresses of its own (RFC 5737 documentation ranges), and
// the tests that count scans audit hosts that no other test audits, so no test uses up a
// limit that another one relies on.
//
// The report cache and the scan counts live as long as the app server, which Playwright
// starts afresh for every run (playwright.config.ts). Every URL that a test expects to be
// audited also carries this run's own `run` parameter, which the URL policy keeps and the
// fixture sites ignore, so its report cannot come from another run's cache even when the
// tests run against a server started by hand.

// How close to its end a scan-count window may be when a test starts counting up to a
// limit: a test that needs longer waits for the next window.
const MIN_WINDOW_LEFT_MS = 15_000;

/**
 * Waits for the next scan-count window when the current one ends within
 * `MIN_WINDOW_LEFT_MS`, so the scans a test counts all fall in one window. Windows start
 * at multiples of `RATE.windowMs` (lib/http/rate-limit.ts), and the runner and the app
 * share a clock.
 */
async function waitIfWindowEndsSoon(): Promise<void> {
  const left = RATE.windowMs - (Date.now() % RATE.windowMs);
  if (left < MIN_WINDOW_LEFT_MS) {
    test.slow();
    await sleep(left + 250);
  }
}

/** Posts `body` to the API as JSON, from the client address `ip`. */
function postAudit(
  request: APIRequestContext,
  ip: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<APIResponse> {
  return request.post(API, {
    data: body,
    headers: { 'x-forwarded-for': ip, ...headers },
  });
}

/** Posts `body` to the API byte for byte, with the content type `contentType`. */
function postRaw(
  request: APIRequestContext,
  ip: string,
  body: string,
  contentType = 'application/json',
): Promise<APIResponse> {
  return request.post(API, {
    data: Buffer.from(body),
    headers: { 'x-forwarded-for': ip, 'content-type': contentType },
  });
}

async function resetFixtureLog(request: APIRequestContext): Promise<void> {
  expect((await request.post(`${CONTROL}/__reset`)).status()).toBe(204);
}

/** The requests the fixture sites have received since the last reset. */
async function fixtureLog(
  request: APIRequestContext,
): Promise<{ site: string; path: string }[]> {
  const res = await request.get(`${CONTROL}/__log`);
  expect(res.status()).toBe(200);
  return res.json();
}

function checkStatus(report: AuditReport, id: CheckId): Status | undefined {
  return report.checks.find((check) => check.id === id)?.status;
}

/** Expects headers that every answer of the API carries: noindex and no CORS. */
function expectApiHeaders(res: APIResponse): void {
  expect(res.headers()['x-robots-tag']).toBe('noindex');
  expect(res.headers()['cache-control']).toBe('no-store');
  expect(res.headers()['access-control-allow-origin']).toBeUndefined();
}

/** Expects an RFC 9457 problem response with `status` and `code`. */
async function expectProblem(
  res: APIResponse,
  status: number,
  code: string,
): Promise<void> {
  expect(res.status()).toBe(status);
  expect(res.headers()['content-type']).toBe('application/problem+json');
  expectApiHeaders(res);
  expect(await res.json()).toEqual({
    type: 'about:blank',
    status,
    code,
    title: expect.any(String),
    detail: expect.any(String),
  });
}

/** Expects a 429 whose `Retry-After` is a whole number of seconds within the window. */
async function expectRateLimited(res: APIResponse): Promise<void> {
  await expectProblem(res, 429, 'rate-limited');
  const retryAfter = res.headers()['retry-after'];
  expect(retryAfter).toMatch(/^\d+$/);
  expect(Number(retryAfter)).toBeGreaterThan(0);
  expect(Number(retryAfter)).toBeLessThanOrEqual(600);
}

test('audits a site, then answers from the cache without fetching', async ({
  request,
}) => {
  const ip = '203.0.113.1';
  const url = `${TIDEWATER}?run=${RUN}`;
  await resetFixtureLog(request);
  const first = await postAudit(request, ip, { url });
  expect(first.status()).toBe(200);
  expect(first.headers()['content-type']).toBe('application/json');
  expect(first.headers()['x-botside-cache']).toBe('miss');
  expectApiHeaders(first);
  const body = await first.json();
  expect(body.ok).toBe(true);
  const report: AuditReport = body.report;
  expect(report.url).toBe(url);
  expect(report.detection.platform).toBe('shopify');
  expect(checkStatus(report, 'reach.fetch')).toBe('pass');
  expect(checkStatus(report, 'read.key-facts')).toBe('warn');
  expect((await fixtureLog(request)).map((entry) => entry.site)).toContain(
    'tidewater',
  );

  await resetFixtureLog(request);
  const again = await postAudit(request, ip, { url });
  expect(again.status()).toBe(200);
  expect(again.headers()['x-botside-cache']).toBe('hit');
  expectApiHeaders(again);
  expect(await again.json()).toEqual(body);
  expect(await fixtureLog(request)).toEqual([]);
});

test('refuses a URL the URL policy blocks', async ({ request }) => {
  const res = await postAudit(request, '203.0.113.2', {
    url: 'http://127.0.0.1/',
  });
  await expectProblem(res, 400, 'blocked-url');
});

test('refuses to audit its own API', async ({ request }) => {
  const res = await postAudit(request, '203.0.113.3', {
    url: 'http://127.0.0.1:3100/api/audit',
  });
  expect(res.status()).toBe(400);
  expect(['blocked-url', 'self-scan']).toContain((await res.json()).code);
});

test('refuses a request that carries its own bot user agent', async ({
  request,
}) => {
  const res = await postAudit(
    request,
    '203.0.113.4',
    { url: TIDEWATER },
    { 'user-agent': BOT_USER_AGENT },
  );
  await expectProblem(res, 400, 'self-scan');
});

test('refuses cross-site browser requests', async ({ request }) => {
  const ip = '203.0.113.5';
  for (const site of ['cross-site', 'same-site']) {
    const res = await postAudit(
      request,
      ip,
      { url: TIDEWATER },
      { 'sec-fetch-site': site },
    );
    await expectProblem(res, 403, 'cross-site');
  }
  // Same-origin and user-initiated requests go on to the URL policy.
  for (const site of ['same-origin', 'none']) {
    const res = await postAudit(
      request,
      ip,
      { url: 'http://127.0.0.1/' },
      { 'sec-fetch-site': site },
    );
    await expectProblem(res, 400, 'blocked-url');
  }
});

test('answers 405 to every method but POST', async ({ request }) => {
  const headers = { 'x-forwarded-for': '203.0.113.8' };
  const get = await request.get(API, { headers });
  await expectProblem(get, 405, 'method-not-allowed');
  expect(get.headers()['allow']).toBe('POST');
  for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const res = await request.fetch(API, { method, headers });
    await expectProblem(res, 405, 'method-not-allowed');
    expect(res.headers()['allow']).toBe('POST');
  }
  const head = await request.head(API, { headers });
  expect(head.status()).toBe(405);
  expect(head.headers()['allow']).toBe('POST');
});

test('refuses a body that is not a JSON object with a url string', async ({
  request,
}) => {
  const ip = '203.0.113.6';
  for (const body of [
    'not json',
    '',
    'null',
    '[]',
    `"${TIDEWATER}"`,
    '{}',
    '{"url":42}',
    '{"url":null}',
  ]) {
    await expectProblem(
      await postRaw(request, ip, body),
      400,
      'invalid-request',
    );
  }
});

test('accepts only a JSON body of at most 8 KB', async ({ request }) => {
  const ip = '203.0.113.7';
  const blocked = JSON.stringify({ url: 'http://127.0.0.1/' });
  for (const contentType of [
    'text/plain',
    'application/x-www-form-urlencoded',
  ]) {
    const res = await postRaw(request, ip, blocked, contentType);
    await expectProblem(res, 415, 'invalid-request');
  }
  // A charset parameter is allowed: the request goes on to the URL policy.
  const withCharset = await postRaw(
    request,
    ip,
    blocked,
    'application/json; charset=utf-8',
  );
  await expectProblem(withCharset, 400, 'blocked-url');

  // 8 KB is 8,192 bytes: a body of exactly that size is read, one byte more is not.
  const ofSize = (bytes: number) => {
    const url = 'http://127.0.0.1/';
    const unpadded = JSON.stringify({ url, padding: '' }).length;
    return JSON.stringify({ url, padding: 'x'.repeat(bytes - unpadded) });
  };
  const atLimit = await postRaw(request, ip, ofSize(8 * 1024));
  await expectProblem(atLimit, 400, 'blocked-url');
  const overLimit = await postRaw(request, ip, ofSize(8 * 1024 + 1));
  await expectProblem(overLimit, 413, 'invalid-request');
});

test('limits the scans of one site', async ({ request }) => {
  await waitIfWindowEndsSoon();
  const ip = '198.51.100.1';
  const page = (n: number) => `https://behaviors.example/ok?run=${RUN}&n=${n}`;
  for (let n = 1; n <= 6; n++) {
    const res = await postAudit(request, ip, { url: page(n) });
    expect(res.status()).toBe(200);
    expect(res.headers()['x-botside-cache']).toBe('miss');
  }
  const seventh = await postAudit(request, ip, { url: page(7) });
  await expectRateLimited(seventh);

  // A cached report is still served: answering from the cache uses no limit.
  const cached = await postAudit(request, ip, { url: page(1) });
  expect(cached.status()).toBe(200);
  expect(cached.headers()['x-botside-cache']).toBe('hit');
});

test('limits the scans from one client address', async ({ request }) => {
  await waitIfWindowEndsSoon();
  // The client is the first x-forwarded-for entry, whatever proxies follow it.
  const from = (proxy: number) => `192.0.2.10, 10.0.0.${proxy}`;
  const urls = [1, 2, 3, 4, 5].flatMap((n) => [
    `https://northlight-studio.example/?run=${RUN}&n=${n}`,
    `https://streamed-meta.example/?run=${RUN}&n=${n}`,
  ]);
  for (const [i, url] of urls.entries()) {
    const res = await postAudit(request, from(i), { url });
    expect(res.status()).toBe(200);
  }
  // Refused for the client, although this site has not been scanned yet.
  const staging = `https://staging-brightside.example/?run=${RUN}`;
  await expectRateLimited(await postAudit(request, from(99), { url: staging }));
  const otherClient = await postAudit(request, '192.0.2.11', { url: staging });
  expect(otherClient.status()).toBe(200);
});
