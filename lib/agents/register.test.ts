import { afterEach, describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/server';
import { memoryStore } from '../cache/report-cache';
import { createConcurrencyGate, createRateLimiter } from '../http/rate-limit';
import type { Runtime } from '../server/runtime';
import { auditSite, registerTools, type AgentDeps } from './register';
import { TOOLS, TOOL_NAMES } from './spec';
import type { ToolResult } from './text';

/*
 * registerTools against a stand-in server that records each registration, so that a handler
 * can be called directly: the spec it is registered with, and the wrapper of rule A3.
 */

interface Registered {
  config: Record<string, unknown>;
  handler: (args: unknown, ctx: unknown) => Promise<ToolResult>;
}

function register(deps: AgentDeps): Map<string, Registered> {
  const tools = new Map<string, Registered>();
  const server = {
    registerTool(
      name: string,
      config: Registered['config'],
      handler: Registered['handler'],
    ) {
      tools.set(name, { config, handler });
    },
  };
  registerTools(server as unknown as McpServer, deps);
  return tools;
}

const DEPS: AgentDeps = {
  runtime: () => ({}) as Runtime,
  site: () => 'https://botside.example',
};

afterEach(() => vi.restoreAllMocks());

describe('registerTools', () => {
  it('registers the three tools with their specs', () => {
    const tools = register(DEPS);
    expect([...tools.keys()]).toEqual([...TOOL_NAMES]);
    for (const name of TOOL_NAMES) {
      const config = tools.get(name)?.config ?? {};
      expect(config.title, name).toBe(TOOLS[name].title);
      expect(config.description, name).toBe(TOOLS[name].description);
      expect(config.annotations, name).toEqual(TOOLS[name].annotations);
      expect(config.inputSchema, name).toBe(TOOLS[name].input);
      expect(config.outputSchema, name).toBe(TOOLS[name].output);
    }
  });

  it('answers a throw with a fixed message and logs it once', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tools = register({
      ...DEPS,
      site: () => {
        throw new Error('broken at https://secret.example/?token=SECRET');
      },
    });
    const result = await tools.get('list_checks')?.handler({}, {});
    expect(result).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: {
              code: 'internal',
              message: 'The tool could not be completed.',
              retryAfterSeconds: null,
            },
          }),
        },
      ],
    });
    expect(logged).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(logged.mock.calls[0][0])) as Record<
      string,
      unknown
    >;
    expect(line).toMatchObject({ event: 'mcp-failed', tool: 'list_checks' });
  });
});

describe('auditSite', () => {
  it('answers internal without a request, and fetches nothing', async () => {
    const runtime = vi.fn(() => ({}) as Runtime);
    const result = await auditSite(
      { ...DEPS, runtime },
      undefined,
      'https://tidewater.example/',
    );
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: {
        code: 'internal',
        message: 'The audit could not be completed.',
        retryAfterSeconds: null,
      },
    });
    expect(runtime).not.toHaveBeenCalled();
  });

  it('logs an internal failure of the audit and answers with the fixed sentence', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runtime = {
      peek: () => Promise.resolve(null),
      limiter: createRateLimiter(memoryStore()),
      gate: createConcurrencyGate(1),
      audit: () =>
        Promise.resolve({
          result: {
            ok: false,
            error: { code: 'internal', message: 'raw SECRET-MARK' },
          },
          cache: 'miss',
          cause: 'store down: SECRET-MARK',
        }),
    } as unknown as Runtime;
    const result = await auditSite(
      {
        ...DEPS,
        runtime: () => runtime,
        env: { BOTSIDE_SITE_URL: 'https://botside.example' },
      },
      new Request('https://botside.example/api/mcp'),
      'https://tidewater.example/',
    );
    expect(result.content[0].text).not.toContain('SECRET-MARK');
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      error: { code: 'internal', message: 'The audit could not be completed.' },
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain('"event":"mcp-failed"');
  });
});
