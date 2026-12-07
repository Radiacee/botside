import { createMcpHandler } from 'mcp-handler';
import { unstable_rethrow } from 'next/navigation';
import { registerTools } from '@/lib/agents/register';
import { MCP_INSTRUCTIONS } from '@/lib/agents/spec';
import { MCP } from '@/lib/config';
import { problem } from '@/lib/http/problem';
import { errorText } from '@/lib/log';
import { callerFrom, isCrossSite } from '@/lib/server/admission';
import { getRuntime } from '@/lib/server/runtime';
import { siteUrl } from '@/lib/site';
import { readText } from '@/app/api/_lib/request';

export const maxDuration = 60;

// Built once: the handler makes a fresh server, with the three tools, for every request.
const handler = createMcpHandler(
  (server) => registerTools(server, { runtime: getRuntime, site: siteUrl }),
  {
    serverInfo: { name: MCP.serverName, version: MCP.serverVersion },
    instructions: MCP_INSTRUCTIONS,
    capabilities: { tools: { listChanged: false } },
    maxSubscriptions: 0, // no stream is ever held open (fact F5)
    telemetry: false,
  },
);

/**
 * `/api/mcp`, the MCP endpoint: stateless, both protocol generations (fact F3). Every method
 * comes here, and the first row that fits answers: a cross-site browser request (`403`); any
 * method but POST, which the handler answers with `405` (fact F4); a body over
 * `MCP.maxBodyBytes` (`413`), one that cannot be read or is not UTF-8 (`400`), or a JSON-RPC
 * batch (`400`), which the handler would serve in full (fact F4); otherwise the handler's
 * answer to the request rebuilt around the body that was read. A throw is logged on one line
 * and answered `500`. Every answer is `noindex`, and `no-store` unless the handler set its own
 * `Cache-Control`.
 */
async function serve(request: Request): Promise<Response> {
  // Read before the try: reading the headers is what makes Next.js render this route per request.
  const caller = callerFrom(request.headers, request.url);
  try {
    if (isCrossSite(caller)) {
      return finish(
        problem(
          403,
          'cross-site',
          'The MCP endpoint cannot be called from another site.',
        ),
      );
    }
    if (request.method !== 'POST') return finish(await handler(request));

    let body: string | null;
    try {
      body = await readText(request, MCP.maxBodyBytes);
    } catch {
      return finish(
        problem(400, 'invalid-request', 'The request body could not be read.'),
      );
    }
    if (body === null) {
      return finish(
        problem(
          413,
          'invalid-request',
          `The request body is larger than ${MCP.maxBodyBytes / 1024} KB.`,
        ),
      );
    }
    if (/^\s*\[/.test(body)) {
      return finish(
        problem(
          400,
          'invalid-request',
          'Send one JSON-RPC message per request, not a batch.',
        ),
      );
    }
    return finish(
      await handler(
        new Request(request.url, {
          method: 'POST',
          headers: request.headers,
          body,
          signal: request.signal,
        }),
      ),
    );
  } catch (error) {
    unstable_rethrow(error); // a signal of Next.js is passed on, as in the catalog route
    // JSON escapes line breaks and control characters, so the entry stays on one line.
    console.error(
      `${request.method} /api/mcp failed: ${JSON.stringify(errorText(error))}`,
    );
    return finish(
      problem(500, 'internal', 'The MCP request could not be answered.'),
    );
  }
}

/** The answer with the endpoint's own headers; a streamed body is passed on as it is (fact F9). */
function finish(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('x-robots-tag', 'noindex');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export {
  serve as GET,
  serve as POST,
  serve as HEAD,
  serve as PUT,
  serve as PATCH,
  serve as DELETE,
  serve as OPTIONS,
};
