import { readFile } from 'node:fs/promises';
import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  controlHandler,
  startFixtureServer,
  type FixtureServer,
} from './server';

const ORIGIN = 'https://selftest.example';

function publicFile(name: string): Promise<string> {
  const url = new URL(`./sites/selftest/public/${name}`, import.meta.url);
  return readFile(url, 'utf8');
}

function listenOnce(port: number): Promise<void> {
  const probe = createServer();
  return new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
  });
}

describe('fixture server', () => {
  let server: FixtureServer;
  let base: string;

  beforeAll(async () => {
    server = await startFixtureServer({ sites: ['selftest'] });
    base = server.hostMap[ORIGIN];
  });
  afterAll(() => server.close());
  beforeEach(() => server.resetRequests());

  it('maps the public origin and its alias to one local port', () => {
    expect(server.hostMap).toEqual({
      [ORIGIN]: base,
      'https://slow-lab.example': base,
    });
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('serves public/index.html for /', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await res.text()).toBe(await publicFile('index.html'));
  });

  it('serves robots.txt as plain text', async () => {
    const res = await fetch(`${base}/robots.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe(await publicFile('robots.txt'));
  });

  it('serves Markdown as plain text and a file named ucp as JSON', async () => {
    const markdown = await fetch(`${base}/agents.md`);
    expect(markdown.headers.get('content-type')).toBe(
      'text/plain; charset=utf-8',
    );
    expect(await markdown.text()).toBe(await publicFile('agents.md'));
    const ucp = await fetch(`${base}/.well-known/ucp`);
    expect(ucp.headers.get('content-type')).toBe('application/json');
    expect(await ucp.json()).toHaveProperty('ucp.version');
  });

  it('answers 404 for an unknown path', async () => {
    const res = await fetch(`${base}/missing`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  });

  it('returns a redirect route verbatim', async () => {
    const res = await fetch(`${base}/moved`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://selftest.example/');
  });

  it('passes path, query and headers to route handlers', async () => {
    const res = await fetch(`${base}/echo?q=mug`, {
      headers: { accept: 'text/markdown' },
    });
    expect(await res.json()).toEqual({
      path: '/echo',
      q: 'mug',
      accept: 'text/markdown',
    });
  });

  it('serves a route file with the content type of its extension', async () => {
    const res = await fetch(`${base}/alias`);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await res.text()).toBe(await publicFile('index.html'));
  });

  it('asks the fallback when no route or file matches', async () => {
    const res = await fetch(`${base}/fallback/anything`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('fallback for /fallback/anything');
  });

  it('adds the site default headers to every response', async () => {
    for (const path of ['/', '/moved', '/missing']) {
      const res = await fetch(`${base}${path}`, { redirect: 'manual' });
      expect(res.headers.get('x-fixture-site')).toBe('selftest');
      await res.arrayBuffer();
    }
  });

  it('waits delayMs before answering', async () => {
    const started = performance.now();
    const res = await fetch(`${base}/slow`);
    expect(await res.text()).toBe('late');
    expect(performance.now() - started).toBeGreaterThanOrEqual(140);
  });

  it('serves the selftest page late on /slow-page, for the streamed scan', async () => {
    const started = performance.now();
    const res = await fetch(`${base}/slow-page`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(await publicFile('index.html'));
    expect(performance.now() - started).toBeGreaterThanOrEqual(1_400);
  });

  it('logs the method, path and headers of every request', async () => {
    const res = await fetch(`${base}/robots.txt?x=1`, {
      headers: { 'user-agent': 'FixtureTest/1.0' },
    });
    await res.text();
    expect(server.requests).toEqual([
      {
        site: 'selftest',
        method: 'GET',
        path: '/robots.txt',
        headers: expect.objectContaining({ 'user-agent': 'FixtureTest/1.0' }),
      },
    ]);
  });

  it('empties the log on resetRequests()', async () => {
    await (await fetch(`${base}/`)).text();
    expect(server.requests).toHaveLength(1);
    server.resetRequests();
    expect(server.requests).toEqual([]);
  });
});

describe('control server', () => {
  let server: FixtureServer;
  let control: Server;
  let controlBase: string;

  beforeAll(async () => {
    server = await startFixtureServer({ sites: ['selftest'] });
    // The handler that `control: true` serves on CONTROL_PORT, here on an ephemeral port.
    control = createHttpServer(controlHandler(server.requests));
    await new Promise<void>((resolve) =>
      control.listen(0, '127.0.0.1', resolve),
    );
    controlBase = `http://127.0.0.1:${(control.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => {
      control.close(resolve);
      control.closeAllConnections();
    });
    await server.close();
  });
  beforeEach(() => server.resetRequests());

  it('answers the health probe', async () => {
    const res = await fetch(`${controlBase}/__health`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('returns the request log as JSON at GET /__log', async () => {
    const page = await fetch(`${server.hostMap[ORIGIN]}/robots.txt`, {
      headers: { 'user-agent': 'FixtureTest/1.0' },
    });
    await page.text();
    const res = await fetch(`${controlBase}/__log`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual([
      {
        site: 'selftest',
        method: 'GET',
        path: '/robots.txt',
        headers: expect.objectContaining({ 'user-agent': 'FixtureTest/1.0' }),
      },
    ]);
  });

  it('empties the log at POST /__reset', async () => {
    await (await fetch(`${server.hostMap[ORIGIN]}/`)).text();
    expect(server.requests).toHaveLength(1);
    const res = await fetch(`${controlBase}/__reset`, { method: 'POST' });
    expect(res.status).toBe(204);
    expect(server.requests).toEqual([]);
    expect(await (await fetch(`${controlBase}/__log`)).json()).toEqual([]);
  });

  it('answers 404 to any other request', async () => {
    const others = [
      ['GET', '/__reset'],
      ['POST', '/__log'],
      ['GET', '/'],
    ];
    for (const [method, path] of others) {
      const res = await fetch(`${controlBase}${path}`, { method });
      expect(res.status).toBe(404);
      await res.arrayBuffer();
    }
  });
});

describe('fixture server lifecycle', () => {
  it('frees its ports on close', async () => {
    const server = await startFixtureServer({ sites: ['selftest'] });
    const base = server.hostMap[ORIGIN];
    await (await fetch(`${base}/`)).text(); // leaves a keep-alive connection open
    await server.close();
    await expect(listenOnce(Number(new URL(base).port))).resolves.toBe(
      undefined,
    );
  });

  it('runs two servers at once without colliding', async () => {
    const [a, b] = await Promise.all([
      startFixtureServer({ sites: ['selftest'] }),
      startFixtureServer({ sites: ['selftest'] }),
    ]);
    try {
      expect(a.hostMap[ORIGIN]).not.toBe(b.hostMap[ORIGIN]);
      await (await fetch(`${a.hostMap[ORIGIN]}/`)).text();
      await (await fetch(`${b.hostMap[ORIGIN]}/robots.txt`)).text();
      expect(a.requests.map((r) => r.path)).toEqual(['/']);
      expect(b.requests.map((r) => r.path)).toEqual(['/robots.txt']);
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  });

  it('ends a stalled response when it closes', async () => {
    const server = await startFixtureServer({ sites: ['selftest'] });
    const res = await fetch(`${server.hostMap[ORIGIN]}/stall`);
    expect(res.status).toBe(200);
    const body = res.text();
    const first = await Promise.race([
      body.then(
        () => 'body',
        () => 'error',
      ),
      sleep(200, 'stalled'),
    ]);
    expect(first).toBe('stalled');
    await server.close();
    await expect(body).rejects.toThrow();
  });

  it('rejects an unknown site', async () => {
    await expect(startFixtureServer({ sites: ['nowhere'] })).rejects.toThrow(
      'nowhere',
    );
  });
});
