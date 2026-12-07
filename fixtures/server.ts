import { existsSync } from 'node:fs';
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
import {
  resolveFixture,
  type ResolvedResponse,
  type RouteHandler,
  type SiteDefinition,
} from './resolve';

export type { RouteHandler, RouteResponse, SiteDefinition } from './resolve';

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
    await send(await resolveFixture(site, request), res);
  } catch (error) {
    // A broken fixture answers 500 with the reason, so the test that hit it shows why.
    if (res.headersSent) {
      res.destroy();
    } else {
      res.writeHead(500, { 'content-type': TEXT }).end(String(error));
    }
  }
}

async function send(
  response: ResolvedResponse,
  res: ServerResponse,
): Promise<void> {
  const { body, headers } = response;
  if (response.delayMs && !(await delay(response.delayMs, res))) return;
  if (res.destroyed) return;
  res.writeHead(response.status, headers);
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

function flattenHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) {
      flat[name] = Array.isArray(value) ? value.join(', ') : value;
    }
  }
  return flat;
}
