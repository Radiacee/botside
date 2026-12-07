import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test';
import type { Client } from '@modelcontextprotocol/client';
import { LIMITS } from '../../lib/config';
import type { CheckId, FetchId } from '../../lib/ids';
import { API_PATHS } from '../../lib/pages';
import type { AuditReport, FetchSummary, Status } from '../../lib/types';
import { contentSecurityPolicy } from '../../next.config';
import { toolJson } from '../helpers/mcp';
import {
  ABUSE,
  asClient,
  connectMcp,
  expectNoAxeViolations,
  fixtureLog,
  reportHref,
  resetFixtureLog,
  submitScan,
  waitIfWindowEndsSoon,
} from './support';

// Hostile input, end to end: addresses the URL policy refuses, and the misbehaving pages of
// the behaviors fixture site under its abuse-lab and bomb-lab aliases. Every request comes
// from the client address 121 ("End-to-end additions" in the Milestone 5 plan), and the
// spec scans the six ABUSE URLs, each once, and nothing else (rules H1 and H2). The later
// tests read the reports of the earlier ones from the cache, so the file runs in order and
// as a whole: a `--grep` that picks one of the later tests alone finds no cached report.
test.describe.configure({ mode: 'serial' });
const CLIENT = 121;
const IP = `198.51.100.${CLIENT}`;
test.use(asClient(CLIENT));

const clients: Client[] = [];
test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

// The addresses of fact K12 and the code each is refused with. A host that is neither an IP
// address nor a local name is a `.example` name, so that nothing here names a real site.
const REFUSED: readonly (readonly [string, 'blocked-url' | 'invalid-url'])[] = [
  ['http://127.0.0.1/', 'blocked-url'],
  ['http://[::1]/', 'blocked-url'],
  ['http://2130706433/', 'blocked-url'],
  ['http://0x7f.0.0.1/', 'blocked-url'],
  ['http://0177.0.0.1/', 'blocked-url'],
  ['http://127.1/', 'blocked-url'],
  ['http://0/', 'blocked-url'],
  ['http://169.254.169.254/latest/meta-data/', 'blocked-url'],
  ['http://10.0.0.5/', 'blocked-url'],
  ['http://192.168.1.1/', 'blocked-url'],
  ['http://[fd00::1]/', 'blocked-url'],
  ['http://[::ffff:127.0.0.1]/', 'blocked-url'],
  // A public IP address as the host.
  ['http://1.1.1.1/', 'blocked-url'],
  ['http://localhost/', 'blocked-url'],
  ['http://intranet/', 'blocked-url'],
  ['http://printer.local/', 'blocked-url'],
  ['http://db.internal/', 'blocked-url'],
  ['http://app.localhost/', 'blocked-url'],
  ['https://user:pass@shop.example/', 'blocked-url'],
  ['https://shop.example:8443/', 'blocked-url'],
  ['ftp://shop.example/', 'invalid-url'],
  ['file:///etc/passwd', 'invalid-url'],
  ['javascript:alert(1)', 'invalid-url'],
  ['gopher://shop.example/', 'invalid-url'],
  [`https://shop.example/?q=${'a'.repeat(LIMITS.maxUrlLength)}`, 'invalid-url'],
];

// The three addresses that are also tried through `audit_site` and the report page, each
// with the code REFUSED gives it.
const ON_EVERY_SURFACE = [
  'http://127.0.0.1/',
  'http://169.254.169.254/latest/meta-data/',
  'https://user:pass@shop.example/',
].map((url) => {
  const code = REFUSED.find(([refused]) => refused === url)?.[1];
  if (code === undefined) throw new Error(`${url} is not in REFUSED`);
  return [url, code] as const;
});

/** Posts `url` to the audit API from this spec's client address. */
function postAudit(
  request: APIRequestContext,
  url: string,
): Promise<APIResponse> {
  return request.post(API_PATHS.audit, {
    data: { url },
    headers: { 'x-forwarded-for': IP },
  });
}

/** Expects an RFC 9457 problem response with `status` and `code`. */
async function expectProblem(
  res: APIResponse,
  status: number,
  code: string,
  label: string,
): Promise<void> {
  expect(res.status(), label).toBe(status);
  expect(res.headers()['content-type'], label).toBe('application/problem+json');
  expect((await res.json()).code, label).toBe(code);
}

/** Audits `url` through the API and expects a report; resolves to it, its size and time. */
async function audit(
  request: APIRequestContext,
  url: string,
): Promise<{ report: AuditReport; body: Buffer; ms: number }> {
  const started = Date.now();
  const res = await postAudit(request, url);
  const body = await res.body();
  const ms = Date.now() - started;
  expect(res.status()).toBe(200);
  const json = JSON.parse(body.toString('utf8')) as {
    ok: boolean;
    report: AuditReport;
  };
  expect(json.ok).toBe(true);
  return { report: json.report, body, ms };
}

function fetchOf(report: AuditReport, id: FetchId): FetchSummary {
  const found = report.fetches.find((entry) => entry.id === id);
  expect(found, id).toBeDefined();
  return found as FetchSummary;
}

function checkStatus(report: AuditReport, id: CheckId): Status | undefined {
  return report.checks.find((check) => check.id === id)?.status;
}

test('every address the URL policy refuses is refused before anything is fetched', async ({
  page,
  request,
}) => {
  await waitIfWindowEndsSoon();
  await resetFixtureLog(request);

  for (const [url, code] of REFUSED) {
    const started = Date.now();
    const res = await postAudit(request, url);
    expect(Date.now() - started, url).toBeLessThan(1_000);
    await expectProblem(res, 400, code, url);
  }

  const client = await connectMcp({ client: CLIENT });
  clients.push(client);
  for (const [url, code] of ON_EVERY_SURFACE) {
    const result = await client.callTool({
      name: 'audit_site',
      arguments: { url },
    });
    expect((result as { isError?: boolean }).isError, url).toBe(true);
    expect(
      (toolJson(result) as { error: { code: string } }).error.code,
      url,
    ).toBe(code);
  }

  for (const [url, code] of ON_EVERY_SURFACE) {
    await submitScan(page, url);
    await expect(page.locator('[data-ui="refusal"]')).toHaveAttribute(
      'data-code',
      code,
    );
  }

  expect(await fixtureLog(request)).toEqual([]);
});

test('a redirect to a private address is not followed', async ({ request }) => {
  await resetFixtureLog(request);
  const { report, ms } = await audit(request, ABUSE.redirectPrivate);
  expect(fetchOf(report, 'page').code).toBe('blocked-url');
  expect(checkStatus(report, 'reach.fetch')).toBe('fail');
  expect(report.score.assessable).toBe(false);
  expect(ms).toBeLessThan(5_000);

  const paths = (await fixtureLog(request)).map((entry) => entry.path);
  expect(paths).toContain('/redirect-private');
  for (const path of paths) {
    expect([
      '/robots.txt',
      '/redirect-private',
      '/sitemap.xml',
      '/llms.txt',
    ]).toContain(path);
  }
});

test('a redirect loop stops at the limit', async ({ request }) => {
  await resetFixtureLog(request);
  const { report } = await audit(request, ABUSE.redirectLoop);
  expect(fetchOf(report, 'page').code).toBe('too-many-redirects');

  const loops = (await fixtureLog(request)).filter(
    (entry) => entry.path === '/redirect-loop',
  ).length;
  expect(loops).toBeGreaterThan(0);
  // The page and its Markdown version, each followed up to the limit.
  expect(loops).toBeLessThanOrEqual(2 * (LIMITS.maxRedirects + 1));
});

test('a gzip bomb is read up to the HTML limit and no further', async ({
  request,
}) => {
  const { report, body } = await audit(request, ABUSE.gzipBomb);
  expect(fetchOf(report, 'page').bytes).toBe(LIMITS.maxHtmlBytes);
  expect(checkStatus(report, 'read.raw-text')).toBe('unknown');
  expect(body.length).toBeLessThan(30 * 1024);
  expect(body.toString('utf8')).not.toContain('\\u0000');
  expect(body.includes(0)).toBe(false);
  expect(report.botView.excerpt).toBe('');

  // The report is cached now, so this reads it without a scan.
  await resetFixtureLog(request);
  const html = await request.get(reportHref(ABUSE.gzipBomb));
  expect(html.status()).toBe(200);
  const bytes = await html.body();
  expect(bytes.toString('utf8')).toContain('data-ui="report"');
  expect(bytes.includes(0)).toBe(false);
  expect(await fixtureLog(request)).toEqual([]);
});

test('a body that never ends is given up on, inside the budget', async ({
  request,
}) => {
  test.setTimeout(90_000);
  const { report, ms } = await audit(request, ABUSE.slowBody);
  expect(fetchOf(report, 'page').code).toBe('timeout');
  expect(ms).toBeGreaterThanOrEqual(LIMITS.requestTimeoutMs);
  expect(ms).toBeLessThan(LIMITS.totalBudgetMs + 5_000);
});

test('an oversize page is cut at the limit', async ({ request }) => {
  const { report, body } = await audit(request, ABUSE.oversize);
  expect(fetchOf(report, 'page').bytes).toBe(LIMITS.maxHtmlBytes);
  expect(report.botView.truncated).toBe(true);
  expect(report.botView.excerpt.length).toBeLessThanOrEqual(
    LIMITS.botViewMaxChars,
  );
  expect(body.length).toBeLessThan(100 * 1024);
});

test('a file that is not a page is refused by its type', async ({
  request,
}) => {
  const { report } = await audit(request, ABUSE.notHtml);
  expect(fetchOf(report, 'page').code).toBe('bad-content-type');
  expect(checkStatus(report, 'reach.fetch')).toBe('fail');
});

test('each of these is a report, not an error page', async ({
  page,
  request,
}) => {
  await resetFixtureLog(request);
  for (const url of [ABUSE.redirectPrivate, ABUSE.gzipBomb]) {
    await page.goto(reportHref(url));
    await expect(page.locator('[data-ui="report"]')).toBeVisible();
    await expectNoAxeViolations(page);
  }
  // Both reports came from the cache.
  expect(await fixtureLog(request)).toEqual([]);
});

// Next.js cannot hand a TRACE request to a route handler or to a proxy: it builds a
// `Request` for either, and Node's `Request` refuses the method (fact K7). So an API route
// answers with the framework's own 500, and this test pins that the answer leaks nothing and
// keeps the headers of next.config.ts; a page answers 405. The deploy checklist denies the
// method at the host (docs/deploy.md).
test('TRACE leaks nothing', async ({ request }) => {
  for (const path of [API_PATHS.audit, API_PATHS.mcp]) {
    const res = await request.fetch(path, { method: 'TRACE' });
    expect(res.status(), path).toBe(500);
    expect(await res.text(), path).toBe('Internal Server Error');
    expect(res.headers()['content-type'], path).toMatch(/^text\/plain\b/);
    expect(res.headers()['x-robots-tag'], path).toBe('noindex');
    expect(res.headers()['content-security-policy'], path).toBe(
      contentSecurityPolicy,
    );
  }
  const home = await request.fetch('/', { method: 'TRACE' });
  expect(home.status()).toBe(405);
  expect(home.headers()['allow']).toContain('GET');
});
