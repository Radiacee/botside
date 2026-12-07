import { PLACEHOLDER_ORIGIN } from '../fixes/escape';
import { API_PATHS } from '../pages';
import type { ToolName } from './spec';

/*
 * Every request and client entry the developers page prints (rule A7): plain strings and data,
 * built from the same headers and bodies an end-to-end test sends to the running app. No I/O.
 */

/** The page the printed requests name: the placeholder origin, which is never fetched. */
export const EXAMPLE_PAGE = `${PLACEHOLDER_ORIGIN}/`;

/** The headers of a POST to the MCP endpoint: the Accept header must name both types. */
export const MCP_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
} as const satisfies Record<string, string>;

const JSON_HEADERS = { 'content-type': 'application/json' } as const;

/** One JSON-RPC `tools/call` request. */
export interface ToolCall {
  jsonrpc: '2.0';
  id: number;
  method: 'tools/call';
  params: { name: ToolName; arguments: Record<string, unknown> };
}

export function toolCall(
  name: ToolName,
  args: Record<string, unknown> = {},
  id = 1,
): ToolCall {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  };
}

/** The JSON body of `POST /api/audit` and `POST /api/explain`. */
export function urlBody(url: string = EXAMPLE_PAGE): { url: string } {
  return { url };
}

/** curl for `POST /api/audit`, sending `urlBody(url)`. */
export function auditCurl(site: string, url?: string): string {
  return curl(site + API_PATHS.audit, JSON_HEADERS, urlBody(url));
}

/** curl for `POST /api/explain`, sending `urlBody(url)`. */
export function explainCurl(site: string, url?: string): string {
  return curl(site + API_PATHS.explain, JSON_HEADERS, urlBody(url));
}

/** curl for `POST /api/mcp`, with both headers of `MCP_HEADERS`. */
export function mcpCurl(site: string, call: ToolCall): string {
  return curl(site + API_PATHS.mcp, MCP_HEADERS, call);
}

/** The entry for a client that connects to an MCP server by URL. */
export function mcpEntry(site: string): string {
  return JSON.stringify({ botside: { url: site + API_PATHS.mcp } }, null, 2);
}

/** The entry for a client that only starts local servers: mcp-remote bridges it to the endpoint. */
export function mcpRemoteEntry(site: string): string {
  return JSON.stringify(
    {
      botside: {
        command: 'npx',
        args: ['-y', 'mcp-remote', site + API_PATHS.mcp],
      },
    },
    null,
    2,
  );
}

/** A TypeScript client that calls audit_site, as `connectMcp` of the end-to-end tests connects. */
export function mcpClientExample(
  site: string,
  url: string = EXAMPLE_PAGE,
): string {
  return [
    "import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';",
    '',
    "const client = new Client({ name: 'my-agent', version: '1.0.0' });",
    `await client.connect(new StreamableHTTPClientTransport(new URL(${tsString(site + API_PATHS.mcp)})));`,
    '',
    'const result = await client.callTool({',
    "  name: 'audit_site',",
    `  arguments: { url: ${tsString(url)} },`,
    '});',
    'console.log(result.structuredContent);',
    '',
    'await client.close();',
    '',
  ].join('\n');
}

// A curl command, one option per line: the URL, each header, then the JSON body as `-d`.
function curl(
  url: string,
  headers: Readonly<Record<string, string>>,
  body: unknown,
): string {
  return [
    `curl ${shellQuote(url)}`,
    ...Object.entries(headers).map(
      ([name, value]) => `  -H ${shellQuote(`${name}: ${value}`)}`,
    ),
    `  -d ${shellQuote(JSON.stringify(body))}`,
  ].join(' \\\n');
}

// One single-quoted shell word: a quote inside closes the word, is written as \' and opens it again.
function shellQuote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

// A single-quoted TypeScript string.
function tsString(text: string): string {
  return `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}
