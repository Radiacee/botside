import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from '@playwright/test';
import { MAX_BODY_BYTES } from '../../app/api/_lib/request';
import { POLICY } from '../../lib/data/policy-facts';
import { API_PATHS } from '../../lib/pages';
import {
  EXPLAIN_LIMIT,
  SLOW,
  fixtureLog,
  resetFixtureLog,
  waitIfWindowEndsSoon,
} from './support';

// The client addresses of this spec ("End-to-end additions" in the Milestone 5 plan): 141
// holds the per-address cap, 142 is the other caller, 143 asks for the summaries. It scans
// only SLOW('cap-1'), SLOW('cap-2'), SLOW('cap-4') and the six URLs of EXPLAIN_LIMIT, each
// once; SLOW('cap-3') is refused before it counts.
const CAP = '198.51.100.141';
const OTHER = '198.51.100.142';
const SUMMARIES = '198.51.100.143';

// The path the slow page is logged under: the fixture log keeps paths without their query.
const SLOW_PATH = '/slow-page';

function postAudit(
  request: APIRequestContext,
  ip: string,
  url: string,
): Promise<APIResponse> {
  return request.post(API_PATHS.audit, {
    data: { url },
    headers: { 'x-forwarded-for': ip },
  });
}

function postExplain(
  request: APIRequestContext,
  ip: string,
  url: string,
): Promise<APIResponse> {
  return request.post(API_PATHS.explain, {
    data: { url },
    headers: { 'x-forwarded-for': ip },
  });
}

async function slowPageRequests(request: APIRequestContext): Promise<number> {
  return (await fixtureLog(request)).filter((entry) => entry.path === SLOW_PATH)
    .length;
}

/** Expects an RFC 9457 problem with `status` and `code`; resolves to its body. */
async function expectProblem(
  res: APIResponse,
  status: number,
  code: string,
): Promise<{ detail: string }> {
  expect(res.status()).toBe(status);
  expect(res.headers()['content-type']).toBe('application/problem+json');
  const body = (await res.json()) as { code: string; detail: string };
  expect(body.code).toBe(code);
  return body;
}

/** The text of the page at `path`, its white space collapsed. */
async function textOf(page: Page, path: string): Promise<string> {
  await page.goto(path);
  return (await page.locator('body').innerText()).replace(/\s+/g, ' ');
}

test('a third scan at once from one address is refused, and costs nothing', async ({
  request,
}) => {
  await waitIfWindowEndsSoon();
  await resetFixtureLog(request);

  const first = postAudit(request, CAP, SLOW('cap-1'));
  const second = postAudit(request, CAP, SLOW('cap-2'));
  // Each scan asks for the page, and 1.5 seconds later for its Markdown version: two
  // requests for the slow page mean both scans are running.
  await expect.poll(() => slowPageRequests(request)).toBeGreaterThanOrEqual(2);

  const third = await postAudit(request, CAP, SLOW('cap-3'));
  const refused = await expectProblem(third, 429, 'rate-limited');
  expect(third.headers()['retry-after']).toBe('5');
  // The API's own sentence for a client over its limit (app/api/audit/route.ts).
  expect(refused.detail).toContain('Too many audits from your address');

  const other = await postAudit(request, OTHER, SLOW('cap-4'));
  expect(other.status()).toBe(200);
  expect((await first).status()).toBe(200);
  expect((await second).status()).toBe(200);

  // Two requests for each scan that ran, none for the refused one.
  expect(await slowPageRequests(request)).toBe(6);
});

test('the sixth summary from one address is refused', async ({ request }) => {
  await waitIfWindowEndsSoon();
  for (const url of EXPLAIN_LIMIT) {
    expect((await postAudit(request, SUMMARIES, url)).status()).toBe(200);
  }
  await resetFixtureLog(request);

  const sixth = EXPLAIN_LIMIT[5];
  for (const url of EXPLAIN_LIMIT.slice(0, 5)) {
    const res = await postExplain(request, SUMMARIES, url);
    expect(res.status()).toBe(200);
    expect((await res.json()).summary.source).toBe('fallback');
  }
  const refused = await postExplain(request, SUMMARIES, sixth);
  await expectProblem(refused, 429, 'rate-limited');
  const retryAfter = refused.headers()['retry-after'];
  expect(retryAfter).toMatch(/^\d+$/);
  expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
  expect(Number(retryAfter)).toBeLessThanOrEqual(600);

  expect((await postExplain(request, OTHER, sixth)).status()).toBe(200);
  expect(await fixtureLog(request)).toEqual([]);
});

test('every POST route refuses a body over its limit', async ({ request }) => {
  const over = MAX_BODY_BYTES + 1;
  // A body over the limit is refused before it is read, so this URL is never scanned.
  const url = EXPLAIN_LIMIT[0];
  const unpadded = JSON.stringify({ url, padding: '' }).length;
  const json = JSON.stringify({ url, padding: 'x'.repeat(over - unpadded) });
  expect(Buffer.byteLength(json)).toBe(over);
  const form = `url=${'x'.repeat(over - 'url='.length)}`;
  expect(Buffer.byteLength(form)).toBe(over);

  const send = (path: string, body: string, type: string) =>
    request.post(path, {
      data: Buffer.from(body),
      headers: { 'x-forwarded-for': OTHER, 'content-type': type },
    });

  await expectProblem(
    await send(API_PATHS.explain, json, 'application/json'),
    413,
    'invalid-request',
  );
  await expectProblem(
    await send(API_PATHS.explain, form, 'application/x-www-form-urlencoded'),
    413,
    'invalid-request',
  );
  await expectProblem(
    await send(API_PATHS.catalog, form, 'application/x-www-form-urlencoded'),
    413,
    'invalid-request',
  );
});

test('the pages name the cap', async ({ page }) => {
  expect(await textOf(page, '/developers')).toContain(
    `${POLICY.concurrentScans} at once on one server, at most ${POLICY.concurrentScansPerClient} of them for one address`,
  );
  const privacy = await textOf(page, '/privacy');
  expect(privacy).toContain(
    `more than ${POLICY.concurrentScansPerClient} scans at once`,
  );
  expect(privacy).toContain('only while they run');
});
