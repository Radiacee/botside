import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { logFailure } from '../log';
import { refusalMessage } from '../report/labels';
import { callerFrom } from '../server/admission';
import { auditForCaller } from '../server/audit';
import type { Runtime } from '../server/runtime';
import { fixSnippet, listChecks } from './catalog';
import { auditDigest } from './digest';
import {
  TOOLS,
  auditSiteInput,
  auditSiteOutput,
  fixSnippetInput,
  fixSnippetOutput,
  listChecksInput,
  listChecksOutput,
  type ToolName,
} from './spec';
import { toolError, toolResult, type ToolResult } from './text';

/** What the tools need from the app: the runtime, Botside's own origin and, in tests, the environment. */
export interface AgentDeps {
  runtime(): Runtime;
  site(): string;
  env?: Record<string, string | undefined>;
}

const TOOL_FAILED = 'The tool could not be completed.';
const AUDIT_FAILED = 'The audit could not be completed.';

/**
 * Registers the three tools of `TOOLS` on `server`, each with its spec's title, description,
 * schemas and annotations. Every handler is wrapped (rule A3): the SDK would answer a throw
 * with the error's own message, so a throw is logged (`mcp-failed`, with the tool's name) and
 * answered with a fixed `internal` error instead.
 */
export function registerTools(server: McpServer, deps: AgentDeps): void {
  server.registerTool(
    'list_checks',
    {
      ...described('list_checks'),
      inputSchema: listChecksInput,
      outputSchema: listChecksOutput,
    },
    guarded('list_checks', () => toolResult(listChecks(deps.site()))),
  );
  server.registerTool(
    'get_fix_snippet',
    {
      ...described('get_fix_snippet'),
      inputSchema: fixSnippetInput,
      outputSchema: fixSnippetOutput,
    },
    guarded('get_fix_snippet', ({ fixId, platform }) =>
      toolResult(fixSnippet(fixId, platform)),
    ),
  );
  server.registerTool(
    'audit_site',
    {
      ...described('audit_site'),
      inputSchema: auditSiteInput,
      outputSchema: auditSiteOutput,
    },
    guarded('audit_site', ({ url }, ctx) =>
      auditSite(deps, ctx.http?.req, url),
    ),
  );
}

function described(name: ToolName) {
  const { title, description, annotations } = TOOLS[name];
  return { title, description, annotations: { ...annotations } };
}

/**
 * The handler, answering a throw with the fixed `internal` error after one logged line. The
 * result is spread into a plain object, the shape the SDK's `CallToolResult` names.
 */
function guarded<Args extends unknown[]>(
  tool: ToolName,
  handler: (...args: Args) => ToolResult | Promise<ToolResult>,
): (...args: Args) => Promise<CallToolResult> {
  return async (...args) => {
    try {
      return { ...(await handler(...args)) };
    } catch (error) {
      logFailure('mcp-failed', error, { tool });
      return { ...toolError('internal', TOOL_FAILED) };
    }
  };
}

/**
 * The tool audit_site: the admission of `POST /api/audit` (`auditForCaller`) for the caller
 * of the HTTP request the tool call came in, then the report as `auditDigest` gives it. A
 * refusal is a tool error with the API's code, the sentence of `refusalMessage` and, for a
 * limit, the seconds to wait. Never rejects: a failure is logged (`mcp-failed`) and answered
 * with a fixed sentence, never the error's own.
 */
export async function auditSite(
  deps: AgentDeps,
  request: Request | undefined,
  url: string,
): Promise<ToolResult> {
  if (request === undefined) return toolError('internal', AUDIT_FAILED);
  try {
    const answer = await auditForCaller(deps.runtime(), {
      rawUrl: url,
      caller: callerFrom(request.headers, request.url),
      env: deps.env,
    });
    switch (answer.kind) {
      case 'report':
        return toolResult(
          auditDigest(answer.report, {
            site: deps.site(),
            cache: answer.cache,
          }),
        );
      case 'refused': {
        const { refusal } = answer;
        return toolError(
          refusal.code,
          refusalMessage(refusal),
          'retryAfterSeconds' in refusal ? refusal.retryAfterSeconds : null,
        );
      }
      case 'failed': {
        const { error, cause } = answer;
        if (error.code !== 'internal') {
          return toolError(error.code, error.message);
        }
        logFailure(
          'mcp-failed',
          new Error(cause ?? 'the audit ended with an internal error'),
          { tool: 'audit_site' },
        );
        return toolError('internal', AUDIT_FAILED);
      }
    }
  } catch (error) {
    logFailure('mcp-failed', error, { tool: 'audit_site' });
    return toolError('internal', AUDIT_FAILED);
  }
}
