import { createMcpHandler } from 'mcp-handler';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Client } from '@modelcontextprotocol/client';
import {
  MCP_TEST_ENDPOINT,
  connectInProcess,
  eventStreamJson,
  rpc,
  toolJson,
  type RouteHandlers,
} from './mcp';

/** A route with one tool, `echo`, that returns its argument as JSON. */
function echoRoute(): RouteHandlers {
  const handler = createMcpHandler(
    (server) => {
      server.registerTool(
        'echo',
        {
          title: 'Echo',
          description: 'Returns its argument.',
          inputSchema: z.strictObject({ text: z.string() }),
        },
        ({ text }) => ({
          content: [{ type: 'text', text: JSON.stringify({ text }) }],
        }),
      );
    },
    { serverInfo: { name: 'echo', version: '1.0.0' }, telemetry: false },
  );
  return { GET: handler, POST: handler };
}

const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe('connectInProcess', () => {
  it.each(['legacy', 'auto'] as const)(
    'lists and calls the tool in %s mode, without a socket',
    async (mode) => {
      const client = await connectInProcess(echoRoute(), { mode });
      clients.push(client);
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(['echo']);
      const result = await client.callTool({
        name: 'echo',
        arguments: { text: 'hi' },
      });
      expect(toolJson(result)).toEqual({ text: 'hi' });
    },
  );
});

describe('rpc', () => {
  it('posts one raw message and answers with the tool list', async () => {
    const response = await rpc(echoRoute(), {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(response.status).toBe(200);
    const messages = eventStreamJson(await response.text());
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: 1,
      result: { tools: [{ name: 'echo' }] },
    });
  });

  it('names a test endpoint on an .example host', () => {
    expect(new URL(MCP_TEST_ENDPOINT).hostname.endsWith('.example')).toBe(true);
  });
});

describe('eventStreamJson', () => {
  it('reads a plain JSON body as one entry', () => {
    expect(eventStreamJson('{"a":1}')).toEqual([{ a: 1 }]);
  });

  it('reads every data line of an event stream', () => {
    expect(
      eventStreamJson('event: message\ndata: {"a":1}\n\ndata: {"b":2}\n\n'),
    ).toEqual([{ a: 1 }, { b: 2 }]);
  });
});

describe('toolJson', () => {
  it('parses the first text block of a result', () => {
    expect(
      toolJson({
        content: [
          { type: 'image', data: '' },
          { type: 'text', text: '{"ok":true}' },
          { type: 'text', text: '{"ok":false}' },
        ],
      }),
    ).toEqual({ ok: true });
  });

  it('throws for a result without a text block', () => {
    expect(() => toolJson({ content: [] })).toThrow(
      'The tool result has no text block.',
    );
  });
});
