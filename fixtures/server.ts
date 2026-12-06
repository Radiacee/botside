import { existsSync, type Stats } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONTROL_PORT,
  FIXTURE_SITES,
  publicOrigins,
  type FixtureSite,
} from './manifest';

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

/** One request to a fixture site; `path` is the URL path without the query string. */
export interface FixtureRequestLog {
  site: string;
  method: string;
  path: string;
  headers: Record<string, string>;
}
export interface FixtureServer {
  hostMap: Record<string, string>;
  requests: FixtureRequestLog[];
  resetRequests(): void;
  close(): Promise<void>;
}

type RouteRequest = Parameters<RouteHandler>[0];
interface LoadedSite extends FixtureSite {
  dir: string;
  definition: SiteDefinition;
}

const HOST = '127.0.0.1';
const SITES_DIR = path.join(import.meta.dirname, 'sites');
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
 * Serves the manifest's fixture sites on 127.0.0.1, each on an ephemeral port unless
 * `fixedPorts` is set; `hostMap` holds the real ports, for each site's public origin and
 * aliases. `control` adds the control server on `CONTROL_PORT`.
 */
export async function startFixtureServer(
  opts: { sites?: string[]; fixedPorts?: boolean; control?: boolean } = {},
): Promise<FixtureServer> {
  const sites = await Promise.all(selectSites(opts.sites).map(loadSite));
  const requests: FixtureRequestLog[] = [];
  const servers: Server[] = [];
  const hostMap: Record<string, string> = {};
  try {
    for (const site of sites) {
      const server = createServer(
        (req, res) => void answerSite(site, req, res, requests),
      );
      const port = await listen(server, opts.fixedPorts ? site.port : 0);
      servers.push(server);
      for (const origin of publicOrigins(site)) {
        hostMap[origin] = `http://${HOST}:${port}`;
      }
    }
    if (opts.control) {
      const control = createServer(controlHandler(requests));
      await listen(control, CONTROL_PORT);
      servers.push(control);
    }
  } catch (error) {
    await Promise.all(servers.map(closeServer));
    throw error;
  }

  let closing: Promise<void> | undefined;
  return {
    hostMap,
    requests,
    resetRequests: () => {
      requests.length = 0;
    },
    close: () =>
      (closing ??= Promise.all(servers.map(closeServer)).then(() => undefined)),
  };
}

function selectSites(slugs: string[] | undefined): FixtureSite[] {
  if (!slugs) return [...FIXTURE_SITES];
  return [...new Set(slugs)].map((slug) => {
    const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
    if (!site) throw new Error(`Unknown fixture site: ${slug}`);
    return site;
  });
}

// A folder without site.ts is static-only; a site whose folder does not exist answers 404.
async function loadSite(site: FixtureSite): Promise<LoadedSite> {
  const dir = path.join(SITES_DIR, site.slug);
  const moduleFile = path.join(dir, 'site.ts');
  if (!existsSync(moduleFile)) return { ...site, dir, definition: {} };
  const loaded = (await import(pathToFileURL(moduleFile).href)) as {
    site?: SiteDefinition;
  };
  if (!loaded.site) throw new Error(`${moduleFile} does not export \`site\``);
  return { ...site, dir, definition: loaded.site };
}

async function answerSite(
  site: LoadedSite,
  req: IncomingMessage,
  res: ServerResponse,
  requests: FixtureRequestLog[],
): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', `http://${HOST}`);
    const request: RouteRequest = {
      path: url.pathname,
      query: url.searchParams,
      headers: flattenHeaders(req.headers),
    };
    requests.push({
      site: site.slug,
      method: req.method ?? 'GET',
      path: request.path,
      headers: request.headers,
    });
    const response =
      routeResponse(site, request) ??
      (await staticResponse(site, request.path)) ??
      site.definition.fallback?.(request) ??
      NOT_FOUND;
    await send(site, response, res);
  } catch (error) {
    // A broken fixture answers 500 with the reason, so the test that hit it shows why.
    if (res.headersSent) {
      res.destroy();
    } else {
      res.writeHead(500, { 'content-type': TEXT }).end(String(error));
    }
  }
}

function routeResponse(
  site: LoadedSite,
  request: RouteRequest,
): RouteResponse | null {
  const route = site.definition.routes?.[request.path];
  if (!route) return null;
  return typeof route === 'function' ? route(request) : route;
}

async function staticResponse(
  site: LoadedSite,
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

async function send(
  site: LoadedSite,
  response: RouteResponse,
  res: ServerResponse,
): Promise<void> {
  const { file } = response;
  const body =
    file === undefined
      ? response.body
      : await readFile(path.resolve(site.dir, file));
  const headers = mergeHeaders(
    file === undefined ? undefined : { 'content-type': contentTypeFor(file) },
    site.definition.defaultHeaders,
    response.headers,
  );
  if (response.delayMs && !(await delay(response.delayMs, res))) return;
  if (res.destroyed) return;
  res.writeHead(response.status ?? 200, headers);
  if (response.stallAfterHeaders) {
    res.flushHeaders();
    if (body !== undefined) res.write(body);
    return;
  }
  res.end(body);
}

/**
 * The control server's handler over a request log: `GET /__health` → `ok`, `GET /__log` →
 * the log as JSON, `POST /__reset` → empties it (204), anything else → 404. `control: true`
 * serves it on `CONTROL_PORT`; tests serve it on an ephemeral port.
 */
export function controlHandler(requests: FixtureRequestLog[]): RequestListener {
  return (req, res) => {
    const pathname = URL.parse(req.url ?? '/', `http://${HOST}`)?.pathname;
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method === 'GET' && pathname === '/__health') {
      res.writeHead(200, { 'content-type': TEXT }).end('ok');
    } else if (method === 'GET' && pathname === '/__log') {
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(requests));
    } else if (method === 'POST' && pathname === '/__reset') {
      requests.length = 0;
      res.writeHead(204).end();
    } else {
      res.writeHead(404, { 'content-type': TEXT }).end('Not found');
    }
  };
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections(); // includes stalled and keep-alive connections
  });
}

// Resolves false instead when the connection closes first.
function delay(ms: number, res: ServerResponse): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      res.off('close', cancel);
      resolve(true);
    }, ms);
    function cancel() {
      clearTimeout(timer);
      resolve(false);
    }
    res.once('close', cancel);
  });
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

function flattenHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) {
      flat[name] = Array.isArray(value) ? value.join(', ') : value;
    }
  }
  return flat;
}
