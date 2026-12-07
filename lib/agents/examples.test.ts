import { describe, expect, it } from 'vitest';
import { MCP_REQUEST_HEADERS } from '@/test/helpers/mcp';
import { PLACEHOLDER_ORIGIN } from '../fixes/escape';
import { API_PATHS } from '../pages';
import {
  EXAMPLE_PAGE,
  MCP_HEADERS,
  auditCurl,
  explainCurl,
  mcpClientExample,
  mcpCurl,
  mcpEntry,
  mcpRemoteEntry,
  toolCall,
  urlBody,
} from './examples';
import { TOOLS } from './spec';

const SITE = 'https://botside.example';

// The `-d` argument of a curl command: the text between `-d '` and the closing quote at the end.
function dataArgument(command: string): string {
  const start = command.indexOf(" -d '");
  expect(start).toBeGreaterThan(-1);
  expect(command.endsWith("'")).toBe(true);
  return command.slice(start + " -d '".length, -1);
}

// What a POSIX shell reads back from a single-quoted word in which `'\''` stands for a quote.
function shellRead(quoted: string): string {
  return quoted.replaceAll("'\\''", "'");
}

describe('the example requests', () => {
  it('builds a tool call as the endpoint reads it', () => {
    expect(EXAMPLE_PAGE).toBe(`${PLACEHOLDER_ORIGIN}/`);
    expect(toolCall('list_checks')).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'list_checks', arguments: {} },
    });
    expect(toolCall('list_checks', {}, 7).id).toBe(7);
    const call = toolCall('audit_site', { url: EXAMPLE_PAGE });
    expect(TOOLS.audit_site.input.parse(call.params.arguments)).toEqual({
      url: EXAMPLE_PAGE,
    });
  });

  it('builds the body of the audit and the summary requests', () => {
    expect(urlBody()).toEqual({ url: EXAMPLE_PAGE });
    expect(urlBody('https://a.example/')).toEqual({
      url: 'https://a.example/',
    });
  });

  it('sends the headers the tests send', () => {
    expect(MCP_HEADERS).toEqual(MCP_REQUEST_HEADERS);
  });

  it('writes the MCP call as curl with both headers', () => {
    const call = toolCall('audit_site', { url: EXAMPLE_PAGE });
    const command = mcpCurl(SITE, call);
    expect(command).toContain(SITE + API_PATHS.mcp);
    for (const [name, value] of Object.entries(MCP_HEADERS)) {
      expect(command).toContain(`-H '${name}: ${value}'`);
    }
    expect(dataArgument(command)).toBe(JSON.stringify(call));
  });

  it('writes a quote in the data so that the shell reads it back', () => {
    const url = "https://a.example/it's";
    const call = toolCall('audit_site', { url });
    const data = dataArgument(mcpCurl(SITE, call));
    expect(data).toContain("'\\''");
    expect(shellRead(data)).toBe(JSON.stringify(call));
    expect(shellRead(dataArgument(auditCurl(SITE, url)))).toBe(
      JSON.stringify(urlBody(url)),
    );
  });

  it('writes the audit and the summary requests as curl', () => {
    const audit = auditCurl(SITE);
    expect(audit).toContain(SITE + API_PATHS.audit);
    expect(audit).toContain("-H 'content-type: application/json'");
    expect(dataArgument(audit)).toBe(JSON.stringify(urlBody()));
    const explain = explainCurl(SITE, 'https://a.example/');
    expect(explain).toContain(SITE + API_PATHS.explain);
    expect(dataArgument(explain)).toBe(
      JSON.stringify(urlBody('https://a.example/')),
    );
  });

  it('writes the two client entries', () => {
    expect(JSON.parse(mcpEntry(SITE))).toEqual({
      botside: { url: SITE + API_PATHS.mcp },
    });
    expect(JSON.parse(mcpRemoteEntry(SITE))).toEqual({
      botside: {
        command: 'npx',
        args: ['-y', 'mcp-remote', SITE + API_PATHS.mcp],
      },
    });
  });

  it('writes the TypeScript client as the end-to-end tests connect', () => {
    const expected = [
      "import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';",
      '',
      "const client = new Client({ name: 'my-agent', version: '1.0.0' });",
      `await client.connect(new StreamableHTTPClientTransport(new URL('${SITE}/api/mcp')));`,
      '',
      'const result = await client.callTool({',
      "  name: 'audit_site',",
      `  arguments: { url: '${EXAMPLE_PAGE}' },`,
      '});',
      'console.log(result.structuredContent);',
      '',
      'await client.close();',
      '',
    ].join('\n');
    expect(mcpClientExample(SITE)).toBe(expected);
    expect(mcpClientExample(SITE, 'https://a.example/')).toContain(
      "arguments: { url: 'https://a.example/' },",
    );
    expect(mcpClientExample(SITE)).not.toMatch(/@\d/);
  });
});
