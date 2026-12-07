import type { Stats } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type * as NodePath from 'node:path';

/**
 * A canned response. `file` is a path relative to the site folder; it is sent instead of
 * `body`, with a content type taken from its extension. `delayMs` holds the whole response
 * back. `stallAfterHeaders` sends the status, headers and any body, then never ends the
 * response, so the connection stays open until the client gives up or the server closes.
 */
export interface RouteResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
  file?: string;
  delayMs?: number;
  stallAfterHeaders?: boolean;
}
export type RouteHandler = (req: {
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
}) => RouteResponse | null;
/**
 * The `site` export of `fixtures/sites/<slug>/site.ts`. Per request: `routes[path]` (a
 * handler may return null to pass), then a file under `public/`, then `fallback`, else 404.
 * `defaultHeaders` go on every response of the site; a route's own headers override them.
 */
export interface SiteDefinition {
  defaultHeaders?: Record<string, string>;
  routes?: Record<string, RouteResponse | RouteHandler>;
  fallback?: RouteHandler;
}

/** What a fixture site answers to one request: the file read, the headers merged. */
export interface ResolvedResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer | string | undefined;
  delayMs?: number;
  stallAfterHeaders?: boolean;
}

type RouteRequest = Parameters<RouteHandler>[0];
interface ResolvableSite {
  dir: string;
  definition: SiteDefinition;
}

// `path` is taken from Node at run time rather than imported: the bundler reads each
// `path.join` and `path.resolve` over an unknown folder as a reference to files under this
// module's folder, and would put the whole of fixtures/ into the file trace of every route
// that builds a sample. next.config.ts traces the three sample sites' folders instead. A
// `/* turbopackIgnore: true */` comment also stops that tracing, but only when it sits on
// every `path` call over the run-time folder; `process.getBuiltinModule` (Node 22.3.0 and
// later) was chosen instead as the documented Node API, one line for the whole file.
const path = process.getBuiltinModule('node:path') as typeof NodePath;
const TEXT = 'text/plain; charset=utf-8';
const NOT_FOUND: RouteResponse = {
  status: 404,
  headers: { 'content-type': TEXT },
  body: 'Not found',
};
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.txt': TEXT,
  '.md': TEXT,
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

/**
 * What a fixture site answers to a request, as the fixture server sends it and the offline
 * fetch reads it: `routes[path]`, then a file under `public/`, then `fallback`, else 404. A
 * `file` is read, and its content type, the site's default headers and the route's own
 * headers are merged in that order. A site whose folder does not exist answers 404. It
 * rejects only when a route names a file that cannot be read, or a handler throws.
 */
export async function resolveFixture(
  site: ResolvableSite,
  request: RouteRequest,
): Promise<ResolvedResponse> {
  const response =
    routeResponse(site, request) ??
    (await staticResponse(site, request.path)) ??
    site.definition.fallback?.(request) ??
    NOT_FOUND;
  const { file } = response;
  const body =
    file === undefined
      ? response.body
      : // The sample sites' folders are traced by next.config.ts; this path must not make
        // Turbopack trace the whole project.
        await readFile(path.resolve(site.dir, file));
  const headers = mergeHeaders(
    file === undefined ? undefined : { 'content-type': contentTypeFor(file) },
    site.definition.defaultHeaders,
    response.headers,
  );
  return {
    status: response.status ?? 200,
    headers,
    body,
    ...(response.delayMs === undefined ? {} : { delayMs: response.delayMs }),
    ...(response.stallAfterHeaders === undefined
      ? {}
      : { stallAfterHeaders: response.stallAfterHeaders }),
  };
}

function routeResponse(
  site: ResolvableSite,
  request: RouteRequest,
): RouteResponse | null {
  const route = site.definition.routes?.[request.path];
  if (!route) return null;
  return typeof route === 'function' ? route(request) : route;
}

async function staticResponse(
  site: ResolvableSite,
  urlPath: string,
): Promise<RouteResponse | null> {
  const publicDir = path.join(site.dir, 'public');
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  let file = path.join(publicDir, decoded);
  if (!file.startsWith(publicDir + path.sep)) return null; // escapes public/
  if ((await statOrNull(file))?.isDirectory()) {
    file = path.join(file, 'index.html');
  }
  if (!(await statOrNull(file))?.isFile()) return null;
  return { file: path.relative(site.dir, file) };
}

function statOrNull(file: string): Promise<Stats | null> {
  return stat(file).catch(() => null);
}

function contentTypeFor(file: string): string {
  if (path.basename(file) === 'ucp') return 'application/json';
  return (
    CONTENT_TYPES[path.extname(file).toLowerCase()] ??
    'application/octet-stream'
  );
}

// Later sources win; names are lower-cased so differently cased duplicates collapse.
function mergeHeaders(
  ...sources: (Record<string, string> | undefined)[]
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const source of sources) {
    for (const [name, value] of Object.entries(source ?? {})) {
      merged[name.toLowerCase()] = value;
    }
  }
  return merged;
}
