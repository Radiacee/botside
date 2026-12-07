import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';

// No import from vitest: Playwright specs use this file too.

/** The handlers of a route file, as a test imports them. */
export interface RouteHandlers {
  GET(request: Request): Promise<Response>;
  POST(request: Request): Promise<Response>;
}

/** Where the in-process clients say the endpoint is; nothing is ever sent there. */
export const MCP_TEST_ENDPOINT = 'https://botside.example/api/mcp';

export const MCP_REQUEST_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
} as const;

/** The envelope a 2026-07-28 request carries in `params._meta`. */
export const MODERN_META: Record<string, unknown> = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': {
    name: 'botside-tests',
    version: '1.0.0',
  },
  'io.modelcontextprotocol/clientCapabilities': {},
};

/** A real MCP client whose transport calls the route's handlers directly: no socket is opened. */
export async function connectInProcess(
  route: RouteHandlers,
  options: { mode?: 'legacy' | 'auto'; headers?: Record<string, string> } = {},
): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(
    new URL(MCP_TEST_ENDPOINT),
    {
      fetch: (input, init) => {
        const request = new Request(input, init);
        return request.method === 'POST'
          ? route.POST(request)
          : route.GET(request);
      },
      requestInit: { headers: options.headers ?? {} },
    },
  );
  const client = new Client(
    { name: 'botside-tests', version: '1.0.0' },
    { versionNegotiation: { mode: options.mode ?? 'legacy' } },
  );
  await client.connect(transport);
  return client;
}

/** One raw JSON-RPC POST to the route, with the headers a client sends and `headers` over them. */
export function rpc(
  route: RouteHandlers,
  message: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return route.POST(
    new Request(MCP_TEST_ENDPOINT, {
      method: 'POST',
      headers: { ...MCP_REQUEST_HEADERS, ...headers },
      body: JSON.stringify(message),
    }),
  );
}

/** The JSON of every `data:` line of an event stream; a plain JSON body gives one entry. */
export function eventStreamJson(text: string): unknown[] {
  const data = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => JSON.parse(line.slice('data:'.length)) as unknown);
  return data.length > 0 ? data : [JSON.parse(text) as unknown];
}

/** The parsed JSON of a tool result's first text block. */
export function toolJson(result: unknown): unknown {
  const content =
    (result as { content?: { type: string; text?: string }[] }).content ?? [];
  const first = content.find((block) => block.type === 'text');
  if (first?.text === undefined)
    throw new Error('The tool result has no text block.');
  return JSON.parse(first.text);
}
