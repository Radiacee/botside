import { expect, test } from '@playwright/test';
import type { Client } from '@modelcontextprotocol/client';
import { urlBody } from '../../lib/agents/examples';
import { CHECK_IDS } from '../../lib/ids';
import { POLICY } from '../../lib/data/policy-facts';
import { API_PATHS, PAGES } from '../../lib/pages';
import { toolJson } from '../helpers/mcp';
import {
  SCANS,
  asClient,
  connectMcp,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The fourth user of spec §4, from one end to the other: an agent lists the checks, audits a
// page, takes a fix, and a person opens the same report. Three surfaces, one cached report.
const CLIENT = 111;
test.use(asClient(CLIENT));

const clients: Client[] = [];
test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function connect(): Promise<Client> {
  const client = await connectMcp({ client: CLIENT });
  clients.push(client);
  return client;
}

type Statuses = Record<string, string>;

function statusesOf(checks: { id: string; status: string }[]): Statuses {
  return Object.fromEntries(checks.map((check) => [check.id, check.status]));
}

test('an agent audits a page, takes a fix, and a person opens the same report', async ({
  page,
  request,
}) => {
  const client = await connect();

  const listed = await client.callTool({ name: 'list_checks', arguments: {} });
  expect(listed.isError).toBeFalsy();
  const { checks } = toolJson(listed) as { checks: { id: string }[] };
  expect(checks).toHaveLength(18);
  expect(checks.map((check) => check.id).sort()).toEqual([...CHECK_IDS].sort());

  const audited = await client.callTool({
    name: 'audit_site',
    arguments: { url: SCANS.mcp },
  });
  expect(audited.isError).toBeFalsy();
  const digest = audited.structuredContent as {
    reportUrl: string;
    platform: { detected: string };
    checks: { id: string; status: string }[];
    fixes: { id: string; platforms: string[] }[];
  };
  // See "Fixture facts": no platform is detected on this page, and `sitemap` is its first fix.
  const [fix] = digest.fixes;
  expect(fix.id).toBe('sitemap');
  expect(digest.platform.detected).toBe('html');
  expect(fix.platforms).toContain(digest.platform.detected);

  const snippet = await client.callTool({
    name: 'get_fix_snippet',
    arguments: { fixId: fix.id, platform: digest.platform.detected },
  });
  expect(snippet.isError).toBeFalsy();
  const general = toolJson(snippet) as {
    fixId: string;
    snippet: { code: string } | null;
  };
  expect(general.fixId).toBe(fix.id);
  expect(general.snippet?.code.length ?? 0).toBeGreaterThan(0);

  await resetFixtureLog(request);

  const api = await request.post(API_PATHS.audit, {
    data: urlBody(SCANS.mcp),
  });
  expect(api.status()).toBe(200);
  expect(api.headers()['x-botside-cache']).toBe('hit');
  const { report } = (await api.json()) as {
    report: { checks: { id: string; status: string }[] };
  };
  expect(statusesOf(report.checks)).toEqual(statusesOf(digest.checks));

  const explained = await request.post(API_PATHS.explain, {
    data: urlBody(SCANS.mcp),
  });
  expect(explained.status()).toBe(200);
  const { summary } = (await explained.json()) as {
    summary: { source: string; text: string };
  };
  expect(summary.source).toBe('fallback');
  expect(summary.text.length).toBeGreaterThan(0);

  await page.goto(digest.reportUrl);
  await expect(page.locator('[data-ui="report"]')).toBeVisible();

  expect(await fixtureLog(request)).toEqual([]);
});

test('every surface names the same limits', async ({ page }) => {
  const client = await connect();
  const { tools } = await client.listTools();
  const auditSite = tools.find((tool) => tool.name === 'audit_site');
  const perSite = `${POLICY.scansPerSite} per site in each ${POLICY.windowMinutes}-minute window`;
  expect(auditSite?.description).toContain(perSite);

  await page.goto(PAGES.developers.path);
  expect(await page.locator('main').innerText()).toContain(perSite);

  await page.goto(PAGES.bot.path);
  expect(await page.locator('main').innerText()).toContain(
    `at most ${POLICY.scansPerSite} times in each ${POLICY.windowMinutes}-minute window`,
  );
});
