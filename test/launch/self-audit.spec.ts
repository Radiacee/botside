import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test';
import { APP_ORIGIN } from '../../fixtures/manifest';
import { runAudit } from '../../lib/audit/run-audit';
import { createSafeFetch } from '../../lib/fetch/safe-fetch';
import { CHECK_IDS, type CheckId } from '../../lib/ids';
import { indexablePaths } from '../../lib/pages';
import { botUserAgent } from '../../lib/site';
import type { AuditReport, Status } from '../../lib/types';
import { LAUNCH_SITE } from './site';

// Botside audits its own build, served under LAUNCH_SITE (playwright.launch.config.ts). The
// engine runs here as a library with no self origin, so that it may read the sample
// reports, and its fetch sends LAUNCH_SITE to the app's loopback port. The table of "The
// self-audit" in the Milestone 5 plan is pinned below, check by check.

const engine = createSafeFetch({
  userAgent: botUserAgent(LAUNCH_SITE),
  selfOrigins: [],
  hostMap: { [LAUNCH_SITE]: APP_ORIGIN },
});

async function audit(path: string): Promise<AuditReport> {
  const result = await runAudit(LAUNCH_SITE + path, {
    fetch: engine,
    selfOrigins: [],
  });
  if (!result.ok) {
    throw new Error(`${path}: ${result.error.code}: ${result.error.message}`);
  }
  return result.report;
}

/** What the engine says about every indexable page of the build. */
const EXPECTED: Record<CheckId, Status> = {
  'reach.fetch': 'pass',
  'reach.robots-ai': 'pass',
  'reach.indexability': 'pass',
  'reach.sitemap': 'pass',
  'reach.redirects-canonical': 'pass',
  'reach.content-signals': 'info',
  'read.raw-text': 'pass',
  'read.key-facts': 'na',
  'read.reviews-visible': 'na',
  'read.metadata-in-head': 'pass',
  'read.semantic-html': 'pass',
  'google.jsonld-valid': 'info',
  'google.product-listing': 'na',
  'google.product-recommended': 'na',
  'google.organization': 'na',
  'agents.ucp-profile': 'na',
  'agents.discovery-files': 'info',
  'agents.markdown-negotiation': 'info',
};

/**
 * The one exception: Botside publishes no Organization data, and its home page says so
 * (decision 4 of the Milestone 5 plan).
 */
const EXCEPTIONS: Record<string, Partial<Record<CheckId, Status>>> = {
  '/': { 'google.organization': 'warn' },
};

function expectedStatuses(path: string): Record<CheckId, Status> {
  return { ...EXPECTED, ...EXCEPTIONS[path] };
}

function statuses(report: AuditReport): Record<string, Status> {
  return Object.fromEntries(
    report.checks.map((check) => [check.id, check.status]),
  );
}

// This test runs first in the file, and the Lighthouse spec asks only for static pages, so
// the dynamic pages of the sweep are asked for cold: `/tools/ai-robots-txt` is the first
// dynamic page this server process renders (fact K4 of the Milestone 5 plan).
test("the engine's verdict on every page of the build", async () => {
  const paths = indexablePaths();
  expect(paths).toHaveLength(30);
  const findings: string[] = [];
  for (const path of paths) {
    const report = await audit(path);
    const expected = expectedStatuses(path);
    // Soft, so that a regression of a scored check, which also lowers the score, still
    // reaches the list of findings below and is named with its path and summary.
    expect
      .soft(
        report.checks.map((check) => check.id),
        path,
      )
      .toEqual([...CHECK_IDS]);
    for (const check of report.checks) {
      if (check.status !== expected[check.id]) {
        findings.push(
          `${path} ${check.id}: ${check.status}, expected ${expected[check.id]} (${check.summary})`,
        );
      }
    }
    const checks = path === '/' ? 13 : 12;
    expect.soft(report.score, path).toMatchObject({
      assessable: true,
      score: 100,
      capped: false,
      assessed: checks,
      total: checks,
    });
    expect.soft(report.detection.platform, path).toBe('nextjs');
    expect.soft(report.siteType, path).toBe('site');
    expect.soft(report.pageType, path).toBe(path === '/' ? 'home' : 'other');
    expect
      .soft(
        report.fetches.map((fetch) => [fetch.id, fetch.status]),
        path,
      )
      .toEqual([
        ['robots', 200],
        ['page', 200],
        ['sitemap', 200],
        ['llms', 200],
        ['markdown', 200],
      ]);
  }
  expect(findings).toEqual([]);
});

test('robots.txt, the sitemap and the canonical links name the public address', async ({
  request,
}) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${LAUNCH_SITE}/sitemap.xml`);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(
    (match) => match[1],
  );
  const absolute = (url: string) => new URL(url, LAUNCH_SITE).href;
  expect(locs.map((loc) => absolute(loc)).sort()).toEqual(
    indexablePaths()
      .map((path) => absolute(path))
      .sort(),
  );
  for (const loc of locs) expect(loc.startsWith(LAUNCH_SITE)).toBe(true);

  const bodies = [robots, sitemap];
  for (const path of ['/', '/checks/reach.fetch']) {
    const html = await (await request.get(path)).text();
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    expect(canonical, path).toBeDefined();
    expect(new URL(canonical ?? '').href, path).toBe(
      new URL(path, LAUNCH_SITE).href,
    );
    bodies.push(html);
  }
  for (const body of bodies) {
    expect(body).not.toContain('127.0.0.1');
    expect(body).not.toContain('localhost');
  }
});

// The one client address of test/launch/ ("End-to-end additions" of the Milestone 5 plan).
const CLIENT = '198.51.100.161';

function postAudit(
  request: APIRequestContext,
  url: string,
  headers: Record<string, string> = {},
): Promise<APIResponse> {
  return request.post('/api/audit', {
    data: { url },
    headers: { 'x-forwarded-for': CLIENT, ...headers },
  });
}

async function expectSelfScan(response: APIResponse): Promise<void> {
  expect(response.status()).toBe(400);
  expect(((await response.json()) as { code: string }).code).toBe('self-scan');
}

test('the app audits its own landing page and refuses its own report pages', async ({
  request,
}) => {
  const landing = await postAudit(request, `${LAUNCH_SITE}/`);
  expect(landing.status()).toBe(200);
  const body = (await landing.json()) as { ok: true; report: AuditReport };
  expect(statuses(body.report)).toEqual(statuses(await audit('/')));
  expect(statuses(body.report)).toEqual(expectedStatuses('/'));

  for (const url of [
    `${LAUNCH_SITE}/report/sample/shopify-store`,
    `${LAUNCH_SITE}/api/audit`,
    `${LAUNCH_SITE}/report?url=https://a.example/`,
  ]) {
    await expectSelfScan(await postAudit(request, url));
  }
  await expectSelfScan(
    await postAudit(request, `${LAUNCH_SITE}/`, {
      'user-agent': botUserAgent(LAUNCH_SITE),
    }),
  );
});
