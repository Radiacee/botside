import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { listChecks } from '@/lib/agents/catalog';
import {
  MCP_INSTRUCTIONS,
  TOOLS,
  TOOL_NAMES,
  auditSiteOutput,
} from '@/lib/agents/spec';
import { createCatalogCache } from '@/lib/cache/catalog-cache';
import { createReportCache, memoryStore } from '@/lib/cache/report-cache';
import { createSummaryCache } from '@/lib/cache/summary-cache';
import { MCP, RATE } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import {
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
  type RateLimiter,
} from '@/lib/http/rate-limit';
import { FIX_IDS } from '@/lib/ids';
import { refusalMessage } from '@/lib/report/labels';
import type { Runtime } from '@/lib/server/runtime';
import { createRuntime } from '@/lib/server/runtime';
import type { AuditReport } from '@/lib/types';
import { HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import {
  MCP_REQUEST_HEADERS,
  MCP_TEST_ENDPOINT,
  MODERN_META,
  connectInProcess,
  rpc,
  toolJson,
} from '@/test/helpers/mcp';
import { makeReport } from '@/test/helpers/report';

const holder = vi.hoisted(() => ({ runtime: undefined as unknown }));
vi.mock('@/lib/server/runtime', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@/lib/server/runtime')>();
  return {
    ...original,
    getRuntime: () =>
      (holder.runtime as Runtime | undefined) ?? original.getRuntime(),
  };
});

import * as auditRoute from '../audit/route';
import * as route from './route';

/*
 * The MCP endpoint in process: a real MCP client whose transport calls this route's handlers,
 * against a runtime of each test's own (fact F9) over the fixture server, and raw requests for
 * what the route refuses before the MCP handler sees the request.
 */

const SITE = 'https://botside.example';
const ENV = { BOTSIDE_SITE_URL: SITE };
// The start of a ten-minute rate window, so a test's scans never cross into the next one.
const START = Date.parse('2026-12-06T10:00:00.000Z');

let server: FixtureServer;
let runtime: Runtime;
let gate: ConcurrencyGate;
let limiter: RateLimiter;
let hit: MockInstance<RateLimiter['hit']>;
const clients: Client[] = [];

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater', 'hostile'] });
});
afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv('BOTSIDE_SITE_URL', SITE);
  const now = () => START;
  limiter = createRateLimiter(memoryStore({ now }), now);
  gate = createConcurrencyGate(RATE.concurrency);
  runtime = createRuntime(ENV, {
    fetch: createFixtureFetch(server),
    cache: createReportCache(memoryStore({ now })),
    catalogs: createCatalogCache(memoryStore({ now })),
    summaries: createSummaryCache(memoryStore({ now })),
    limiter,
    gate,
    now: () => new Date(START),
  });
  hit = vi.spyOn(limiter, 'hit');
  holder.runtime = runtime;
  server.resetRequests();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  holder.runtime = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

let nextIp = 1;

/** A connected client from an address of its own, unless `headers` names one. */
async function connect(
  mode: 'legacy' | 'auto' = 'legacy',
  headers: Record<string, string> = {},
): Promise<Client> {
  const client = await connectInProcess(route, {
    mode,
    headers: { 'x-forwarded-for': `198.51.100.${nextIp++}`, ...headers },
  });
  clients.push(client);
  return client;
}

interface ErrorJson {
  error: { code: string; message: string; retryAfterSeconds: number | null };
}

async function auditSite(client: Client, url: string) {
  return client.callTool({ name: 'audit_site', arguments: { url } });
}

function errorOf(result: unknown): ErrorJson['error'] {
  expect((result as { isError?: boolean }).isError).toBe(true);
  return (toolJson(result) as ErrorJson).error;
}

function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => [
      key,
      ...keysOf(child),
    ]);
  }
  return [];
}

describe.each(['legacy', 'auto'] as const)('the MCP endpoint (%s)', (mode) => {
  it('lists the three tools', async () => {
    const client = await connect(mode);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
    for (const tool of tools) {
      const spec = TOOLS[tool.name as keyof typeof TOOLS];
      expect(tool.title, tool.name).toBe(spec.title);
      expect(tool.description, tool.name).toBe(spec.description);
      expect(tool.annotations, tool.name).toEqual(spec.annotations);
      expect(tool.outputSchema?.additionalProperties, tool.name).toBe(false);
    }
    const fix = tools.find((tool) => tool.name === 'get_fix_snippet');
    const fixId = fix?.inputSchema.properties?.fixId as { enum?: unknown };
    expect(fixId.enum).toEqual([...FIX_IDS]);
    expect(client.getInstructions()).toBe(MCP_INSTRUCTIONS);
    expect(client.getServerCapabilities()).toEqual({
      tools: { listChanged: false },
    });
  });

  it('list_checks', async () => {
    const client = await connect(mode);
    const result = await client.callTool({
      name: 'list_checks',
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(listChecks(SITE));
    expect(toolJson(result)).toEqual(listChecks(SITE));
  });

  it('get_fix_snippet', async () => {
    const client = await connect(mode);
    const robots = await client.callTool({
      name: 'get_fix_snippet',
      arguments: { fixId: 'robots-ai-rules', platform: 'html' },
    });
    expect(robots.isError).toBeFalsy();
    expect(robots.structuredContent).toMatchObject({
      snippet: { kind: 'code', lang: 'txt', filename: 'robots.txt' },
    });

    const none = await client.callTool({
      name: 'get_fix_snippet',
      arguments: { fixId: 'next-metadata-in-head', platform: 'shopify' },
    });
    expect(none.isError).toBeFalsy();
    expect(none.structuredContent).toMatchObject({ snippet: null });

    const badPlatform = await client.callTool({
      name: 'get_fix_snippet',
      arguments: { fixId: 'robots-ai-rules', platform: '<script>' },
    });
    expect(badPlatform.isError).toBe(true);
    const badText = (badPlatform.content as { text: string }[])[0].text;
    expect(badText.startsWith('Input validation error')).toBe(true);
    expect(badText).not.toContain('<script>');

    const extraKey = await client.callTool({
      name: 'get_fix_snippet',
      arguments: { fixId: 'robots-ai-rules', platform: 'html', more: 1 },
    });
    expect(extraKey.isError).toBe(true);
    expect(
      (extraKey.content as { text: string }[])[0].text.startsWith(
        'Input validation error',
      ),
    ).toBe(true);
  });

  it('audit_site audits, then answers from the cache', async () => {
    const url = `https://tidewater.example/?era=${mode}`;
    const client = await connect(mode);

    const first = await auditSite(client, url);
    expect(first.isError).toBeFalsy();
    const digest = auditSiteOutput.parse(first.structuredContent);
    expect(digest.cache).toBe('miss');
    expect(server.requests[0]?.path).toBe('/robots.txt');
    expect(server.requests[0]?.headers['user-agent']).toContain('BotsideBot');
    const report = await runtime.peek(url);
    expect(report).not.toBeNull();
    expect(digest.checks.map((check) => [check.id, check.status])).toEqual(
      report?.checks.map((check) => [check.id, check.status]),
    );

    const seen = server.requests.length;
    const hits = hit.mock.calls.length;
    const second = await auditSite(client, url);
    expect(second.isError).toBeFalsy();
    expect(second.structuredContent).toMatchObject({ cache: 'hit' });
    expect(server.requests).toHaveLength(seen);
    expect(hit.mock.calls).toHaveLength(hits);
  });

  it('keeps the hostile page out of the result', async () => {
    const client = await connect(mode);
    const result = await auditSite(
      client,
      `https://hostile.example/products/x?era=${mode}`,
    );
    expect(result.isError).toBeFalsy();
    const text = (result.content as { text: string }[])[0].text;
    const structured = JSON.stringify(result.structuredContent);
    for (const marker of HOSTILE_MARKERS) {
      expect(text).not.toContain(marker);
      expect(structured).not.toContain(marker);
    }
    expect(keysOf(result.structuredContent)).not.toContain('excerpt');
  });
});

describe('audit_site within the scan limits', () => {
  let audit: MockInstance<Runtime['audit']>;
  const base = makeReport();

  beforeEach(() => {
    audit = vi.spyOn(runtime, 'audit').mockImplementation(async (url) => ({
      result: { ok: true, report: { ...base, url } as AuditReport },
      cache: 'miss',
    }));
  });

  it('refuses the eleventh scan from one address', async () => {
    const client = await connect('legacy', {
      'x-forwarded-for': '203.0.113.1',
    });
    for (let i = 1; i <= POLICY.scansPerClient; i += 1) {
      const result = await auditSite(client, `https://site${i}.example/`);
      expect(result.isError, `scan ${i}`).toBeFalsy();
    }
    const refused = await auditSite(client, 'https://site99.example/');
    const error = errorOf(refused);
    expect(toolJson(refused)).toEqual({
      error: {
        code: 'rate-limited',
        message: expect.any(String) as unknown,
        retryAfterSeconds: expect.any(Number) as unknown,
      },
    });
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(600);
    expect(audit).toHaveBeenCalledTimes(POLICY.scansPerClient);
  });

  it('the API and the MCP endpoint count against one budget', async () => {
    const ip = '203.0.113.2';
    for (let i = 1; i <= 5; i += 1) {
      const response = await auditRoute.POST(
        new Request(`${SITE}/api/audit`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': ip,
          },
          body: JSON.stringify({ url: `https://api${i}.example/` }),
        }),
      );
      expect(response.status, `API scan ${i}`).toBe(200);
    }
    const client = await connect('legacy', { 'x-forwarded-for': ip });
    for (let i = 1; i <= 5; i += 1) {
      const result = await auditSite(client, `https://mcp${i}.example/`);
      expect(result.isError, `MCP scan ${i}`).toBeFalsy();
    }
    const refused = await auditSite(client, 'https://mcp99.example/');
    expect(errorOf(refused).code).toBe('rate-limited');
    expect(audit).toHaveBeenCalledTimes(10);
  });

  it('refuses the seventh scan of one site, with the sentence for the site', async () => {
    for (let i = 1; i <= POLICY.scansPerSite; i += 1) {
      const client = await connect('legacy', {
        'x-forwarded-for': `203.0.113.${10 + i}`,
      });
      const result = await auditSite(client, `https://shop.example/p${i}`);
      expect(result.isError, `scan ${i}`).toBeFalsy();
    }
    const client = await connect('legacy', {
      'x-forwarded-for': '203.0.113.99',
    });
    const error = errorOf(await auditSite(client, 'https://shop.example/p99'));
    expect(error.code).toBe('rate-limited');
    expect(error.message).toBe(
      refusalMessage({
        code: 'rate-limited',
        scope: 'site',
        retryAfterSeconds: error.retryAfterSeconds ?? 0,
      }),
    );
  });

  it('answers busy when every place of the gate is taken, and counts nothing', async () => {
    const client = await connect();
    const releases: (() => void)[] = [];
    for (;;) {
      const release = gate.tryEnter();
      if (release === null) break;
      releases.push(release);
    }
    try {
      const error = errorOf(await auditSite(client, 'https://busy.example/'));
      expect(error.code).toBe('busy');
      expect(error.retryAfterSeconds).toBe(5);
      expect(hit).not.toHaveBeenCalled();
    } finally {
      for (const release of releases) release();
    }
  });

  it.each([
    ['a BotsideBot client', 'https://other.example/', 'self-scan', true],
    ['Botside’s own API', `${SITE}/api/audit`, 'self-scan', false],
    ['a loopback address', 'http://127.0.0.1/', 'blocked-url', false],
    ['an address that is not a URL', 'not a url', 'invalid-url', false],
  ])('refuses %s without a scan or a count', async (_name, url, code, bot) => {
    const client = await connect(
      'legacy',
      bot ? { 'user-agent': 'Mozilla/5.0 (compatible; BotsideBot/1.0)' } : {},
    );
    expect(errorOf(await auditSite(client, url)).code).toBe(code);
    expect(audit).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });
});

describe('an error inside a tool', () => {
  it('is answered with a fixed message and logged once', async () => {
    const client = await connect();
    vi.spyOn(runtime, 'peek').mockRejectedValue(
      new Error('store exploded: SECRET-MARK'),
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await auditSite(client, 'https://tidewater.example/');
    expect(errorOf(result)).toEqual({
      code: 'internal',
      message: 'The audit could not be completed.',
      retryAfterSeconds: null,
    });
    const text = (result.content as { text: string }[])[0].text;
    expect(text).not.toContain('SECRET-MARK');
    expect(text).not.toContain('exploded');
    expect(logged).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(logged.mock.calls[0][0])) as Record<
      string,
      unknown
    >;
    expect(line.event).toBe('mcp-failed');
    expect(line.tool).toBe('audit_site');
  });
});

describe('the HTTP guard', () => {
  const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

  /** The headers every answer of the route carries. */
  function expectGuarded(response: Response): void {
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('cache-control')).not.toBeNull();
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  }

  async function expectProblem(
    response: Response,
    status: number,
    code: string,
  ): Promise<{ detail: string }> {
    expectGuarded(response);
    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toBe(
      'application/problem+json',
    );
    const body = (await response.json()) as { code: string; detail: string };
    expect(body.code).toBe(code);
    return body;
  }

  function post(
    body: BodyInit,
    headers: Record<string, string> = {},
    init: RequestInit = {},
  ): Promise<Response> {
    return route.POST(
      new Request(MCP_TEST_ENDPOINT, {
        method: 'POST',
        headers: { ...MCP_REQUEST_HEADERS, ...headers },
        body,
        ...init,
      }),
    );
  }

  it.each(['cross-site', 'same-site'])(
    'refuses a browser request that is %s',
    async (site) => {
      const response = await rpc(route, LIST, { 'sec-fetch-site': site });
      await expectProblem(response, 403, 'cross-site');
    },
  );

  it.each([['same-origin'], ['none'], [null]])(
    'serves sec-fetch-site %s',
    async (site) => {
      const response = await rpc(
        route,
        LIST,
        site === null ? {} : { 'sec-fetch-site': site },
      );
      expectGuarded(response);
      expect(response.status).toBe(200);
    },
  );

  /** A JSON-RPC message padded with spaces to exactly `bytes` bytes. */
  function paddedTo(bytes: number): string {
    const text = JSON.stringify(LIST);
    return text + ' '.repeat(bytes - text.length);
  }

  it('refuses a body over the cap by its content-length', async () => {
    const body = paddedTo(MCP.maxBodyBytes + 1);
    const response = await post(body, {
      'content-length': String(body.length),
    });
    const problem = await expectProblem(response, 413, 'invalid-request');
    expect(problem.detail).toBe('The request body is larger than 64 KB.');
  });

  it('refuses a body over the cap as a stream without a content-length', async () => {
    const bytes = new TextEncoder().encode(paddedTo(MCP.maxBodyBytes + 1));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 8192) {
          controller.enqueue(bytes.slice(i, i + 8192));
        }
        controller.close();
      },
    });
    const response = await post(stream, {}, { duplex: 'half' } as RequestInit);
    await expectProblem(response, 413, 'invalid-request');
  });

  it('counts the cap in bytes, not characters, without a content-length', async () => {
    // Each '€' is one character and three bytes of UTF-8.
    const text = JSON.stringify(LIST);
    const pad = '€'.repeat(Math.ceil((MCP.maxBodyBytes - text.length) / 3) + 1);
    const body = JSON.stringify({ ...LIST, params: { _meta: { pad } } });
    expect(body.length).toBeLessThan(MCP.maxBodyBytes);
    expect(new TextEncoder().encode(body).byteLength).toBeGreaterThan(
      MCP.maxBodyBytes,
    );
    const request = new Request(MCP_TEST_ENDPOINT, {
      method: 'POST',
      headers: MCP_REQUEST_HEADERS,
      body,
    });
    expect(request.headers.get('content-length')).toBeNull();
    const response = await route.POST(request);
    const problem = await expectProblem(response, 413, 'invalid-request');
    expect(problem.detail).toBe('The request body is larger than 64 KB.');
  });

  it('serves a body of exactly the cap', async () => {
    const response = await post(paddedTo(MCP.maxBodyBytes));
    expectGuarded(response);
    expect(response.status).not.toBe(413);
  });

  it.each([
    ['a batch', JSON.stringify([LIST, LIST])],
    ['a batch after white space', ` \n\t${JSON.stringify([LIST])}`],
  ])('refuses %s', async (_name, body) => {
    const problem = await expectProblem(
      await post(body),
      400,
      'invalid-request',
    );
    expect(problem.detail).toContain('not a batch');
  });

  it('refuses a body that is not UTF-8', async () => {
    const problem = await expectProblem(
      await post(new Uint8Array([0xff, 0xfe])),
      400,
      'invalid-request',
    );
    expect(problem.detail).toBe('The request body could not be read.');
  });

  it.each(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const)(
    'answers %s with 405',
    async (method) => {
      const response = await route[method](
        new Request(MCP_TEST_ENDPOINT, {
          method,
          headers: MCP_REQUEST_HEADERS,
        }),
      );
      expectGuarded(response);
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    },
  );

  it.each([
    ['application/json alone', { accept: 'application/json' }],
    ['*/*', { accept: '*/*' }],
  ])('answers accept %s with 406', async (_name, headers) => {
    const response = await rpc(route, LIST, headers);
    expectGuarded(response);
    expect(response.status).toBe(406);
  });

  it('answers a request without an accept header with 406', async () => {
    const response = await route.POST(
      new Request(MCP_TEST_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(LIST),
      }),
    );
    expectGuarded(response);
    expect(response.status).toBe(406);
  });

  it('holds no subscription stream open', async () => {
    const response = await rpc(
      route,
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'subscriptions/listen',
        params: {
          notifications: { toolsListChanged: true },
          _meta: MODERN_META,
        },
      },
      {
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'subscriptions/listen',
      },
    );
    expectGuarded(response);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'open'>((resolve) => {
      timer = setTimeout(() => resolve('open'), 1000);
    });
    const ended = response.text().then(() => 'ended' as const);
    try {
      expect(await Promise.race([ended, timeout])).toBe('ended');
    } finally {
      clearTimeout(timer);
      if (response.bodyUsed) await response.body?.cancel().catch(() => {});
    }
  });
});
