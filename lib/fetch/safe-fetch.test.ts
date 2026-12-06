import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib, { brotliCompressSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../config';
import type { FetchOk, FetchResult } from '../types';
import {
  createSafeFetch,
  isPublicAddress,
  parseFixtureOrigins,
  type SafeFetchDeps,
} from './safe-fetch';

const UA =
  'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)';
const PUBLIC = 'https://t.example';
const PREVIEW = 'https://preview.example';
const MB = 1024 * 1024;

type Route = (req: IncomingMessage, res: ServerResponse) => void;
interface TestSite {
  origin: string; // http://127.0.0.1:<port>
  requests: { path: string; headers: IncomingHttpHeaders }[]; // path includes the query
}

const servers: Server[] = [];
afterEach(() => Promise.all(servers.splice(0).map(closeServer)));

/** A local server for one test; `routes` is keyed by path without the query. */
async function startSite(routes: Record<string, Route>): Promise<TestSite> {
  const requests: TestSite['requests'] = [];
  const server = createServer((req, res) => {
    const path = req.url ?? '/';
    requests.push({ path, headers: req.headers });
    const route = routes[new URL(path, 'http://site').pathname];
    if (route) route(req, res);
    else res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, requests };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

function text(body: string, type = 'text/html; charset=utf-8'): Route {
  return (_req, res) => res.writeHead(200, { 'content-type': type }).end(body);
}

function redirect(location: string, status = 302): Route {
  return (_req, res) => res.writeHead(status, { location }).end();
}

const stall: Route = (_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.write('<html>');
};

// Mapped origins never need DNS; a lookup here would turn into a failed fetch.
const noLookup = vi.fn(async (host: string): Promise<string[]> => {
  throw new Error(`unexpected DNS lookup for ${host}`);
});

function safeFetchFor(site: TestSite, deps: Partial<SafeFetchDeps> = {}) {
  return createSafeFetch({
    userAgent: UA,
    selfOrigins: ['https://botside.example'],
    hostMap: { [PUBLIC]: site.origin },
    lookup: noLookup,
    ...deps,
  });
}

function unmappedFetch(lookup: SafeFetchDeps['lookup']) {
  return createSafeFetch({ userAgent: UA, selfOrigins: [], lookup });
}

function expectOk(result: FetchResult): FetchOk {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return result;
}

describe('createSafeFetch', () => {
  it('fetches a mapped page and reports it in public space', async () => {
    const page = '<!doctype html><title>Hi</title>';
    const site = await startSite({
      '/page': (_req, res) =>
        res
          .writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Fixture-Note': 'Mixed Case',
          })
          .end(page),
    });
    noLookup.mockClear();

    const result = expectOk(
      await safeFetchFor(site)(`${PUBLIC}/page?utm_source=x#top`),
    );

    expect(result).toMatchObject({
      finalUrl: 'https://t.example/page',
      status: 200,
      body: page,
      bytes: page.length,
      truncated: false,
      redirects: [],
    });
    expect(result.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(result.headers['x-fixture-note']).toBe('Mixed Case');
    for (const name of Object.keys(result.headers)) {
      expect(name).toBe(name.toLowerCase());
    }
    expect(result.ms).toBeGreaterThanOrEqual(0);
    expect(site.requests.map((r) => r.path)).toEqual(['/page']);
    expect(noLookup).not.toHaveBeenCalled();
  });

  it('sends the bot user agent and the requested accept header, and no credentials', async () => {
    const site = await startSite({ '/': text('ok') });

    expectOk(
      await safeFetchFor(site)(`${PUBLIC}/`, { accept: 'text/markdown' }),
    );

    const { headers } = site.requests[0];
    expect(headers['user-agent']).toBe(UA);
    expect(headers.accept).toBe('text/markdown');
    expect(headers).not.toHaveProperty('cookie');
    expect(headers).not.toHaveProperty('authorization');
  });

  it('accepts any type when no accept header is asked for', async () => {
    const site = await startSite({ '/': text('ok') });

    expectOk(await safeFetchFor(site)(`${PUBLIC}/`));

    expect(site.requests[0].headers.accept).toBe('*/*');
  });

  it('joins repeated response headers', async () => {
    const site = await startSite({
      '/': (_req, res) =>
        res
          .writeHead(200, [
            ['Content-Type', 'text/plain'],
            ['Set-Cookie', 'a=1'],
            ['Set-Cookie', 'b=2'],
          ])
          .end('ok'),
    });

    const result = expectOk(await safeFetchFor(site)(`${PUBLIC}/`));

    expect(result.headers['set-cookie']).toBe('a=1, b=2');
  });

  it('follows relative redirects and lists each hop in public space', async () => {
    const site = await startSite({
      '/start': redirect('/middle', 301),
      '/middle': redirect('end?step=2'),
      '/end': text('done'),
    });

    const result = expectOk(await safeFetchFor(site)(`${PUBLIC}/start`));

    expect(result.redirects).toEqual([
      'https://t.example/middle',
      'https://t.example/end?step=2',
    ]);
    expect(result).toMatchObject({
      finalUrl: 'https://t.example/end?step=2',
      status: 200,
      body: 'done',
    });
    expect(site.requests.map((r) => r.path)).toEqual([
      '/start',
      '/middle',
      '/end?step=2',
    ]);
  });

  it('follows five redirects but not six', async () => {
    const hop: Route = (req, res) => {
      const left = Number(
        new URL(req.url ?? '/', 'http://site').searchParams.get('left'),
      );
      if (left > 0) redirect(`/hop?left=${left - 1}`)(req, res);
      else text('arrived')(req, res);
    };
    const site = await startSite({ '/hop': hop });

    const five = expectOk(await safeFetchFor(site)(`${PUBLIC}/hop?left=5`));
    expect(five.redirects).toHaveLength(5);
    expect(five.body).toBe('arrived');

    const six = await safeFetchFor(site)(`${PUBLIC}/hop?left=6`);
    expect(six).toMatchObject({ ok: false, code: 'too-many-redirects' });
  });

  it('returns a redirect status without a Location header as it is', async () => {
    const site = await startSite({
      '/': (_req, res) =>
        res.writeHead(302, { 'content-type': 'text/plain' }).end('stay'),
    });

    const result = expectOk(await safeFetchFor(site)(`${PUBLIC}/`));

    expect(result).toMatchObject({ status: 302, body: 'stay', redirects: [] });
  });

  it('refuses a redirect to the cloud metadata address', async () => {
    const site = await startSite({
      '/': redirect('http://169.254.169.254/latest/meta-data'),
    });

    const result = await safeFetchFor(site)(`${PUBLIC}/`);

    expect(result).toMatchObject({ ok: false, code: 'blocked-url' });
    expect(site.requests).toHaveLength(1);
  });

  it('refuses a redirect to the local address behind the map', async () => {
    let local = '';
    const site = await startSite({
      '/': (req, res) => redirect(`${local}/secret`)(req, res),
      '/secret': text('secret'),
    });
    local = site.origin;

    const result = await safeFetchFor(site)(`${PUBLIC}/`);

    expect(result).toMatchObject({ ok: false, code: 'blocked-url' });
    expect(site.requests.map((r) => r.path)).toEqual(['/']);
  });

  it('refuses a redirect to an unmapped host that resolves to a private address', async () => {
    const lookup = vi.fn(async () => ['10.0.0.1']);
    const site = await startSite({ '/': redirect('https://other.example/') });

    const result = await safeFetchFor(site, { lookup })(`${PUBLIC}/`);

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
    expect(lookup).toHaveBeenCalledWith('other.example');
  });

  it('reports an unusable redirect target as invalid-url', async () => {
    const site = await startSite({ '/': redirect('https://exa mple.com/') });

    const result = await safeFetchFor(site)(`${PUBLIC}/`);

    expect(result).toMatchObject({ ok: false, code: 'invalid-url' });
  });

  describe('with allowUrl', () => {
    it('ends as robots-disallowed at a redirect the caller disallows, naming it without requesting it', async () => {
      const site = await startSite({
        '/go': redirect('/blocked/page'),
        '/blocked/page': text('blocked'),
      });
      const allowUrl = vi.fn(
        (url: string) => !new URL(url).pathname.startsWith('/blocked/'),
      );

      const result = await safeFetchFor(site)(`${PUBLIC}/go`, { allowUrl });

      expect(result).toEqual({
        ok: false,
        code: 'robots-disallowed',
        url: 'https://t.example/blocked/page',
        ms: expect.any(Number),
      });
      expect(allowUrl).toHaveBeenCalledWith('https://t.example/blocked/page');
      expect(site.requests.map((r) => r.path)).toEqual(['/go']);
    });

    it('follows redirects the caller allows as before, asking about each hop in public space', async () => {
      const site = await startSite({
        '/start': redirect('/middle', 301),
        '/middle': redirect('end?step=2'),
        '/end': text('done'),
      });
      const allowUrl = vi.fn<(url: string) => boolean>(() => true);

      const result = expectOk(
        await safeFetchFor(site)(`${PUBLIC}/start`, { allowUrl }),
      );

      expect(result).toMatchObject({
        finalUrl: 'https://t.example/end?step=2',
        status: 200,
        body: 'done',
        redirects: ['https://t.example/middle', 'https://t.example/end?step=2'],
      });
      expect(allowUrl.mock.calls).toEqual([
        ['https://t.example/middle'],
        ['https://t.example/end?step=2'],
      ]);
      expect(site.requests.map((r) => r.path)).toEqual([
        '/start',
        '/middle',
        '/end?step=2',
      ]);
    });

    it('never asks about the first URL', async () => {
      const site = await startSite({ '/page': text('ok') });
      const allowUrl = vi.fn<(url: string) => boolean>(() => false);

      const result = expectOk(
        await safeFetchFor(site)(`${PUBLIC}/page`, { allowUrl }),
      );

      expect(result.body).toBe('ok');
      expect(allowUrl).not.toHaveBeenCalled();
    });

    it.each([
      [
        'throws',
        () => {
          throw new Error('the robots gate broke');
        },
      ],
      // A callback that forgot to answer.
      ['answers anything but true', () => undefined as unknown as boolean],
    ])('blocks a redirect hop when allowUrl %s', async (_, allowUrl) => {
      const site = await startSite({
        '/go': redirect('/next'),
        '/next': text('next'),
      });

      const result = await safeFetchFor(site)(`${PUBLIC}/go`, { allowUrl });

      expect(result).toMatchObject({
        ok: false,
        code: 'robots-disallowed',
        url: 'https://t.example/next',
      });
      expect(site.requests.map((r) => r.path)).toEqual(['/go']);
    });

    it('applies its own URL policy to a hop before asking the caller', async () => {
      const site = await startSite({
        '/': redirect('http://169.254.169.254/latest/meta-data'),
      });
      const allowUrl = vi.fn<(url: string) => boolean>(() => true);

      const result = await safeFetchFor(site)(`${PUBLIC}/`, { allowUrl });

      expect(result).toMatchObject({ ok: false, code: 'blocked-url' });
      expect(allowUrl).not.toHaveBeenCalled();
    });
  });

  it('applies the URL policy before DNS', async () => {
    const lookup = vi.fn(async () => ['93.184.216.34']);
    const fetch = unmappedFetch(lookup);

    expect(await fetch('http://127.0.0.1/')).toMatchObject({
      ok: false,
      code: 'blocked-url',
    });
    expect(await fetch('ftp://example.com/')).toMatchObject({
      ok: false,
      code: 'invalid-url',
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('refuses a host when any address it resolves to is private', async () => {
    const lookup = vi.fn(async () => ['93.184.216.34', '10.0.0.1']);

    const result = await unmappedFetch(lookup)('https://mixed.example/');

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
    expect(lookup).toHaveBeenCalledWith('mixed.example');
  });

  it.each([
    '::ffff:127.0.0.1',
    '100.64.0.1',
    '169.254.169.254',
    '0.0.0.0',
    'fd12::1',
    '64:ff9b::a00:1',
    '::7f00:1',
  ])('refuses a host that resolves to %s', async (address) => {
    const result = await unmappedFetch(async () => [address])(
      'https://unmapped.example/',
    );

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
  });

  it('reports a failed or empty lookup as dns', async () => {
    const failing = unmappedFetch(async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND'), {
        code: 'ENOTFOUND',
      });
    });
    expect(await failing('https://missing.example/')).toMatchObject({
      ok: false,
      code: 'dns',
    });

    const empty = unmappedFetch(async () => []);
    expect(await empty('https://empty.example/')).toMatchObject({
      ok: false,
      code: 'dns',
    });
  });

  it('stops reading at maxBytes', async () => {
    const site = await startSite({
      '/big': text('x'.repeat(3 * MB), 'text/plain'),
    });

    const result = expectOk(
      await safeFetchFor(site)(`${PUBLIC}/big`, { maxBytes: 2 * MB }),
    );

    expect(result).toMatchObject({ truncated: true, bytes: 2 * MB });
    expect(result.body).toHaveLength(2 * MB);
  });

  it('caps the decoded size of a compressed body', async () => {
    const bomb = gzipSync(Buffer.alloc(3 * MB));
    const site = await startSite({
      '/bomb': (_req, res) =>
        res
          .writeHead(200, {
            'content-type': 'text/plain',
            'content-encoding': 'gzip',
          })
          .end(bomb),
    });

    const result = expectOk(
      await safeFetchFor(site)(`${PUBLIC}/bomb`, { maxBytes: 2 * MB }),
    );

    expect(result).toMatchObject({ truncated: true, bytes: 2 * MB });
  });

  // zlib has zstd from Node 22.15 on, and `engines` allows any 22.x: an older Node skips the
  // zstd case and says why.
  const { zstdCompressSync } = zlib as Partial<typeof zlib>;
  it.for([
    ['br', brotliCompressSync],
    ['zstd', zstdCompressSync],
  ] as const)(
    'refuses a %s body and never asks for one',
    async ([encoding, compress], context) => {
      if (compress === undefined) {
        return context.skip(
          `zlib.zstdCompressSync needs Node 22.15 or later; this is ${process.version}`,
        );
      }
      const packed = compress('hello');
      const site = await startSite({
        '/packed': (_req, res) =>
          res
            .writeHead(200, {
              'content-type': 'text/plain',
              'content-encoding': encoding,
            })
            .end(packed),
      });

      const result = await safeFetchFor(site)(`${PUBLIC}/packed`);

      expect(result).toMatchObject({ ok: false, code: 'network' });
      expect(site.requests[0].headers['accept-encoding']).toBe('gzip, deflate');
    },
  );

  it('gives up on a stalled body after timeoutMs', async () => {
    const site = await startSite({ '/stall': stall });
    const started = performance.now();

    const result = await safeFetchFor(site)(`${PUBLIC}/stall`, {
      timeoutMs: 300,
    });

    expect(result).toMatchObject({ ok: false, code: 'timeout' });
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('ends as timeout when the caller aborts', async () => {
    const site = await startSite({ '/stall': stall });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);

    const result = await safeFetchFor(site)(`${PUBLIC}/stall`, {
      signal: controller.signal,
    });

    expect(result).toMatchObject({ ok: false, code: 'timeout' });
  });

  it('stops waiting for a lookup that never settles', async () => {
    const lookup = vi.fn(() => new Promise<string[]>(() => {}));

    const result = await unmappedFetch(lookup)('https://hang.example/', {
      timeoutMs: 100,
    });

    expect(result).toMatchObject({ ok: false, code: 'timeout' });
    expect(lookup).toHaveBeenCalledWith('hang.example');
  });

  describe('with an option it cannot use', () => {
    it.each([Number.NaN, -1, Infinity])(
      'keeps the default size cap for maxBytes %s',
      async (maxBytes) => {
        const site = await startSite({
          '/big': text('x'.repeat(3 * MB), 'text/plain'),
        });

        const result = expectOk(
          await safeFetchFor(site)(`${PUBLIC}/big`, { maxBytes }),
        );

        expect(result).toMatchObject({
          truncated: true,
          bytes: LIMITS.maxHtmlBytes,
        });
      },
    );

    // Each of these would make a timer fire at once.
    it.each([-1, Number.NaN, Infinity, 2 ** 31])(
      'keeps the default time limit for timeoutMs %s',
      async (timeoutMs) => {
        const site = await startSite({
          '/late': (req, res) => {
            setTimeout(() => text('late')(req, res), 100);
          },
        });

        const result = await safeFetchFor(site)(`${PUBLIC}/late`, {
          timeoutMs,
        });

        expect(expectOk(result).body).toBe('late');
      },
    );

    it('fails without sending anything for a signal that is not an AbortSignal', async () => {
      const site = await startSite({ '/': text('ok') });

      const result = await safeFetchFor(site)(`${PUBLIC}/`, {
        signal: {} as AbortSignal,
      });

      expect(result).toMatchObject({ ok: false, code: 'network' });
      expect(result.ms).toBeGreaterThanOrEqual(0);
      expect(site.requests).toEqual([]);
    });
  });

  it('refuses a body that is not text', async () => {
    const site = await startSite({ '/logo': text('PNG', 'image/png') });

    const result = await safeFetchFor(site)(`${PUBLIC}/logo`);

    expect(result).toMatchObject({
      ok: false,
      code: 'bad-content-type',
      status: 200,
    });
  });

  it('reads a body that declares no content type', async () => {
    const site = await startSite({
      '/': (_req, res) => res.writeHead(200).end('User-agent: *'),
    });

    const result = expectOk(await safeFetchFor(site)(`${PUBLIC}/`));

    expect(result.body).toBe('User-agent: *');
  });

  it('refuses to fetch Botside itself and sends nothing', async () => {
    const site = await startSite({ '/report': text('report') });

    const result = await safeFetchFor(site, { selfOrigins: [PUBLIC] })(
      `${PUBLIC}/report?url=x`,
    );

    expect(result).toMatchObject({ ok: false, code: 'self-scan' });
    expect(site.requests).toEqual([]);
  });

  it('refuses a redirect into Botside itself', async () => {
    const site = await startSite({
      '/go': redirect('/api/audit'),
      '/api/audit': text('{}', 'application/json'),
    });

    const result = await safeFetchFor(site, { selfOrigins: [PUBLIC] })(
      `${PUBLIC}/go`,
    );

    expect(result).toMatchObject({ ok: false, code: 'self-scan' });
    expect(site.requests.map((r) => r.path)).toEqual(['/go']);
  });

  it("refuses an origin the call names as Botside's own, and sends nothing", async () => {
    const site = await startSite({ '/report': text('report') });
    const fetch = safeFetchFor(site, {
      hostMap: { [PUBLIC]: site.origin, [PREVIEW]: site.origin },
    });

    const result = await fetch(`${PREVIEW}/report?url=x`, {
      selfOrigins: [PREVIEW],
    });

    expect(result).toMatchObject({ ok: false, code: 'self-scan' });
    expect(site.requests).toEqual([]);
  });

  it("refuses a redirect into an origin the call names as Botside's own", async () => {
    const site = await startSite({
      '/go': redirect(`${PREVIEW}/api/audit`),
      '/api/audit': text('{}', 'application/json'),
    });
    const fetch = safeFetchFor(site, {
      hostMap: { [PUBLIC]: site.origin, [PREVIEW]: site.origin },
    });

    expect(
      await fetch(`${PUBLIC}/go`, { selfOrigins: [PREVIEW] }),
    ).toMatchObject({ ok: false, code: 'self-scan' });
    expect(await fetch(`${PUBLIC}/go`)).toMatchObject({
      ok: true,
      status: 200,
    });
  });

  it('reports a dropped connection as network', async () => {
    const site = await startSite({ '/drop': (req) => req.socket.destroy() });

    const result = await safeFetchFor(site)(`${PUBLIC}/drop`);

    expect(result).toMatchObject({ ok: false, code: 'network' });
  });

  it('reports a failed TLS handshake as tls', async () => {
    const site = await startSite({ '/': text('plain http') });
    const fetch = createSafeFetch({
      userAgent: UA,
      selfOrigins: [],
      hostMap: { [PUBLIC]: site.origin.replace('http:', 'https:') },
      lookup: noLookup,
    });

    const result = await fetch(`${PUBLIC}/`);

    expect(result).toMatchObject({ ok: false, code: 'tls' });
  });

  it.each([404, 503])(
    'returns a %i response with its text body',
    async (status) => {
      const site = await startSite({
        '/': (_req, res) =>
          res.writeHead(status, { 'content-type': 'text/plain' }).end('nope'),
      });

      const result = await safeFetchFor(site)(`${PUBLIC}/`);

      expect(result).toMatchObject({ ok: true, status, body: 'nope' });
    },
  );
});

// The allowed cases cannot go through createSafeFetch without a real request.
describe('isPublicAddress', () => {
  it.each([
    ['93.184.216.34', true],
    ['2606:4700::1111', true],
    ['::ffff:93.184.216.34', true],
    ['::ffff:10.0.0.1', false],
    ['::7f00:1', false],
    // 6to4 (2002::/16) and Teredo (2001::/32) wrap an IPv4 address, which may be private, for a relay.
    ['2002:5db8:d822::1', false],
    ['2002:a00:1::1', false],
    ['2001:0:4136:e378:8000:63bf:3fff:fdd2', false],
    ['not an address', false],
  ])('%s → %s', (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe('parseFixtureOrigins', () => {
  it('maps a public origin to its local port', () => {
    expect(
      parseFixtureOrigins({
        BOTSIDE_FIXTURE_ORIGINS: 'https://a.example=http://127.0.0.1:4101',
      }),
    ).toEqual({ 'https://a.example': 'http://127.0.0.1:4101' });
  });

  it('reads a comma-separated list', () => {
    expect(
      parseFixtureOrigins({
        BOTSIDE_FIXTURE_ORIGINS:
          'https://a.example=http://127.0.0.1:4101,https://b.example=http://127.0.0.1:4102',
      }),
    ).toEqual({
      'https://a.example': 'http://127.0.0.1:4101',
      'https://b.example': 'http://127.0.0.1:4102',
    });
  });

  it('returns nothing on Vercel', () => {
    expect(
      parseFixtureOrigins({
        BOTSIDE_FIXTURE_ORIGINS: 'https://a.example=http://127.0.0.1:4101',
        VERCEL: '1',
      }),
    ).toEqual({});
  });

  it('returns nothing when the variable is unset', () => {
    expect(parseFixtureOrigins({})).toEqual({});
  });

  it('ignores a local side that is not http://127.0.0.1:<port>', () => {
    const entries = [
      'https://b.example=http://10.0.0.1:4102',
      'https://c.example=https://127.0.0.1:4103',
      'https://d.example=http://localhost:4104',
      'https://e.example=http://127.0.0.1',
      'https://f.example=http://127.0.0.1:4106/path',
      'https://g.example=http://127.0.0.1:99999',
      'https://a.example=http://127.0.0.1:4101',
    ];

    expect(
      parseFixtureOrigins({ BOTSIDE_FIXTURE_ORIGINS: entries.join(',') }),
    ).toEqual({ 'https://a.example': 'http://127.0.0.1:4101' });
  });

  it('ignores a public side that the URL policy refuses', () => {
    expect(
      parseFixtureOrigins({
        BOTSIDE_FIXTURE_ORIGINS:
          'http://localhost=http://127.0.0.1:4101,not a url=http://127.0.0.1:4102',
      }),
    ).toEqual({});
  });
});
