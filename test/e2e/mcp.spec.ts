import { expect, test, type APIResponse } from '@playwright/test';
import type { Client } from '@modelcontextprotocol/client';
import { TOOL_NAMES } from '../../lib/agents/spec';
import { API_PATHS } from '../../lib/pages';
import { HOSTILE_MARKERS } from '../helpers/fix-context';
import { MCP_REQUEST_HEADERS, toolJson } from '../helpers/mcp';
import {
  APP_ORIGIN,
  BOT_USER_AGENT,
  SCANS,
  asClient,
  connectMcp,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The MCP endpoint of the running app, through a real MCP client over HTTP (client address 81).
const CLIENT = 81;
test.use(asClient(CLIENT));
const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

const clients: Client[] = [];
test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function connect(
  options: { mode?: 'legacy' | 'auto'; headers?: Record<string, string> } = {},
): Promise<Client> {
  const client = await connectMcp({ client: CLIENT, ...options });
  clients.push(client);
  return client;
}

function auditSite(client: Client, url: string) {
  return client.callTool({ name: 'audit_site', arguments: { url } });
}

function errorCode(result: unknown): string {
  expect((result as { isError?: boolean }).isError).toBe(true);
  return (toolJson(result) as { error: { code: string } }).error.code;
}

function textOf(result: unknown): string {
  return (result as { content: { text: string }[] }).content[0].text;
}

function expectGuarded(response: APIResponse): void {
  expect(response.headers()['x-robots-tag']).toBe('noindex');
  expect(response.headers()['access-control-allow-origin']).toBeUndefined();
}

test('a real MCP client reaches the three tools in both protocol generations', async () => {
  for (const mode of ['legacy', 'auto'] as const) {
    const client = await connect({ mode });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
    const result = await client.callTool({
      name: 'get_fix_snippet',
      arguments: { fixId: 'robots-ai-rules', platform: 'html' },
    });
    expect(result.isError).toBeFalsy();
    const { snippet } = toolJson(result) as { snippet: { code: string } };
    expect(snippet.code).toContain('User-agent: *');
  }
});

test('audit_site audits a fixture site as BotsideBot, then answers from the cache', async ({
  request,
}) => {
  await resetFixtureLog(request);
  const client = await connect();

  const first = await auditSite(client, SCANS.mcp);
  expect(first.isError).toBeFalsy();
  const { cache } = first.structuredContent as { cache: string };
  // Another spec may have asked first.
  expect(['miss', 'hit']).toContain(cache);
  if (cache === 'miss') {
    const log = await fixtureLog(request);
    expect(log[0]?.path).toBe('/robots.txt');
    for (const entry of log) {
      expect(entry.headers['user-agent']).toContain('BotsideBot');
    }
  }

  const second = await auditSite(client, SCANS.mcp);
  expect(second.structuredContent).toMatchObject({ cache: 'hit' });

  await resetFixtureLog(request);
  const third = await auditSite(client, SCANS.mcp);
  expect(third.structuredContent).toMatchObject({ cache: 'hit' });
  expect(await fixtureLog(request)).toEqual([]);
});

test("the result keeps the hostile page's text out", async ({ request }) => {
  const client = await connect();
  const result = await auditSite(client, SCANS.mcp);
  expect(result.isError).toBeFalsy();
  const structured = JSON.stringify(result.structuredContent);
  for (const marker of HOSTILE_MARKERS) {
    expect(textOf(result)).not.toContain(marker);
    expect(structured).not.toContain(marker);
  }
  const { notice, reportUrl } = result.structuredContent as {
    notice: string;
    reportUrl: string;
  };
  expect(notice).toContain('untrusted');
  expect(reportUrl.startsWith(`${APP_ORIGIN}/report?url=`)).toBe(true);

  await resetFixtureLog(request);
  const page = await request.get(reportUrl);
  expect(page.status()).toBe(200);
  expect(await page.text()).toContain('data-ui="report"');
  expect(await fixtureLog(request)).toEqual([]);
});

test('the endpoint refuses what the API refuses', async ({ request }) => {
  await resetFixtureLog(request);

  const bot = await connect({ headers: { 'user-agent': BOT_USER_AGENT } });
  expect(errorCode(await auditSite(bot, SCANS.mcp))).toBe('self-scan');

  const client = await connect();
  expect(errorCode(await auditSite(client, 'http://127.0.0.1/'))).toBe(
    'blocked-url',
  );
  // The app under test lives on a loopback address, which the URL policy refuses before the
  // self-scan rule is asked.
  expect(['blocked-url', 'self-scan']).toContain(
    errorCode(await auditSite(client, `${APP_ORIGIN}/api/audit`)),
  );

  expect(await fixtureLog(request)).toEqual([]);
});

test('the route answers browsers and odd requests as documented', async ({
  request,
}) => {
  const crossSite = await request.post(API_PATHS.mcp, {
    headers: { ...MCP_REQUEST_HEADERS, 'sec-fetch-site': 'cross-site' },
    data: LIST,
  });
  expect(crossSite.status()).toBe(403);
  expectGuarded(crossSite);

  const get = await request.get(API_PATHS.mcp);
  expect(get.status()).toBe(405);
  expect(get.headers()['allow']).toBe('POST');
  expectGuarded(get);

  const large = await request.post(API_PATHS.mcp, {
    headers: MCP_REQUEST_HEADERS,
    data: JSON.stringify(LIST).padEnd(70_000, ' '),
  });
  expect(large.status()).toBe(413);
  expectGuarded(large);

  const batch = await request.post(API_PATHS.mcp, {
    headers: MCP_REQUEST_HEADERS,
    data: JSON.stringify([LIST, LIST]),
  });
  expect(batch.status()).toBe(400);
  expectGuarded(batch);
});
