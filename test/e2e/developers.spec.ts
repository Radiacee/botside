import { expect, test } from '@playwright/test';
import type { Client } from '@modelcontextprotocol/client';
import {
  EXAMPLE_PAGE,
  MCP_HEADERS,
  mcpEntry,
  mcpRemoteEntry,
  toolCall,
  urlBody,
} from '../../lib/agents/examples';
import { TOOL_NAMES } from '../../lib/agents/spec';
import { API_ERRORS } from '../../lib/data/developer-docs';
import { API_PATHS, PAGES } from '../../lib/pages';
import { eventStreamJson } from '../helpers/mcp';
import {
  APP_ORIGIN,
  asClient,
  connectMcp,
  expectNoAxeViolations,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The developers page, and the requests it prints sent to the running app (rule A7). It scans
// nothing: no request here names an address that could be fetched.
const CLIENT = 101;
test.use(asClient(CLIENT));

const PATH = PAGES.developers.path;
const SECTIONS = [
  'The JSON API',
  'The MCP endpoint',
  'The three tools',
  'Text from the audited site',
  'Limits',
  'The optional summary',
  'What the API does not do',
];

const clients: Client[] = [];
test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

test('the developers page is static, complete and accessible', async ({
  page,
  request,
}) => {
  await resetFixtureLog(request);
  const response = await page.goto(PATH);
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toContain('s-maxage');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h2')).toHaveText(SECTIONS);
  const text = (await page.locator('main').textContent()) ?? '';
  expect(text).toContain(APP_ORIGIN + API_PATHS.mcp);
  expect(text).toContain(APP_ORIGIN + API_PATHS.audit);
  await expectNoAxeViolations(page);

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await fixtureLog(request)).toEqual([]);

  await page.goto('/');
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Developers', exact: true })
    .click();
  await expect(page).toHaveURL(PATH);
});

test('the printed MCP call is the call the endpoint answers', async ({
  page,
  request,
}) => {
  await page.goto(PATH);
  const text = (await page.locator('main').textContent()) ?? '';
  expect(text).toContain(
    JSON.stringify(toolCall('audit_site', { url: EXAMPLE_PAGE })),
  );

  const list = await request.post(API_PATHS.mcp, {
    headers: MCP_HEADERS,
    data: toolCall('list_checks'),
  });
  expect(list.status()).toBe(200);
  const body = await list.text();
  // As the page says: one data: line of an event stream.
  expect(
    body.split('\n').filter((line) => line.startsWith('data:')),
  ).toHaveLength(1);
  const entries = eventStreamJson(body) as {
    result: { structuredContent: { checks: unknown[] } };
  }[];
  expect(entries).toHaveLength(1);
  expect(entries[0].result.structuredContent.checks).toHaveLength(18);

  const jsonOnly = await request.post(API_PATHS.mcp, {
    headers: { ...MCP_HEADERS, accept: 'application/json' },
    data: toolCall('list_checks'),
  });
  expect(jsonOnly.status()).toBe(406);

  const fix = await request.post(API_PATHS.mcp, {
    headers: MCP_HEADERS,
    data: toolCall('get_fix_snippet', { fixId: 'sitemap', platform: 'nextjs' }),
  });
  expect(fix.status()).toBe(200);
  const [answer] = eventStreamJson(await fix.text()) as {
    result: { isError?: boolean; structuredContent: { fixId: string } };
  }[];
  expect(answer.result.isError).toBeFalsy();
  expect(answer.result.structuredContent.fixId).toBe('sitemap');
});

test('the printed entries and the printed tool list are the real ones', async ({
  page,
}) => {
  await page.goto(PATH);
  const text = (await page.locator('main').textContent()) ?? '';
  for (const entry of [mcpEntry(APP_ORIGIN), mcpRemoteEntry(APP_ORIGIN)]) {
    // Shiki keeps the code's text, line breaks included.
    expect(text).toContain(entry);
  }

  const client = await connectMcp({ client: CLIENT });
  clients.push(client);
  const { tools } = await client.listTools();
  const names = await page.locator('h3 code').allTextContents();
  expect(names).toEqual(tools.map((tool) => tool.name));
  expect(names).toEqual([...TOOL_NAMES]);

  for (const tool of tools) {
    const printed = await page
      .locator(`[data-tool="${tool.name}"] [data-ui="code-block"] pre`)
      .textContent();
    const { $schema, ...listed } = tool.inputSchema as Record<string, unknown>;
    void $schema;
    expect(JSON.parse(printed ?? ''), tool.name).toEqual(listed);
  }
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page works without JavaScript and for a link-preview bot', async ({
    page,
    request,
  }) => {
    await page.goto(PATH);
    const sample = page.locator('#tools [data-ui="disclosure"]');
    await sample.locator('summary').click();
    await expect(
      sample.locator('[data-ui="code-block"][data-lang="json"]'),
    ).toBeVisible();

    const preview = await request.get(PATH, {
      headers: { 'user-agent': 'Twitterbot/1.0' },
    });
    expect(preview.status()).toBe(200);
    const body = await preview.text();
    expect(body).toContain('data-ui="code-block"');
    expect(body).toContain('reach.robots-ai');
  });
});

test('the documented errors are the errors', async ({ request }) => {
  const cases: {
    code: string;
    data: unknown;
    headers: Record<string, string>;
  }[] = [
    { code: 'invalid-request', data: {}, headers: {} },
    {
      code: 'blocked-url',
      data: urlBody('http://127.0.0.1/'),
      headers: {},
    },
    {
      code: 'cross-site',
      data: urlBody('http://127.0.0.1/'),
      headers: { 'sec-fetch-site': 'cross-site' },
    },
  ];
  for (const { code, data, headers } of cases) {
    const row = API_ERRORS.find((error) => error.code === code);
    expect(row, code).toBeDefined();
    const response = await request.post(API_PATHS.audit, { data, headers });
    expect(response.status(), code).toBe(row?.status);
    expect(((await response.json()) as { code: string }).code, code).toBe(code);
  }
});
