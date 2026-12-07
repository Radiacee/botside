import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSites } from '@/lib/samples/build';
import type { FetchResult, SafeFetch, SafeFetchOptions } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { repoPath } from '@/test/helpers/repo';
import { FIXTURE_SITES } from './manifest';
import { createOfflineFetch, type OfflineSite } from './offline';
import { startFixtureServer, type FixtureServer } from './server';
import { site as selftest } from './sites/selftest/site';

const SAMPLE_FIXTURES = ['lumen', 'northlight', 'fernhill'];
const PER_SITE: [string, SafeFetchOptions?][] = [
  ['/robots.txt'],
  ['<entry>'],
  ['<entry>', { accept: 'text/markdown' }],
  ['/llms.txt'],
  ['/agents.md'],
  ['/.well-known/ucp'],
  ['/sitemap.xml'],
  ['/wp-sitemap.xml'],
  ['/nope'],
];
const LUMEN_ONLY = [
  '/products.json?limit=50',
  '/products/amber-glow-candle.js',
  '/products/candle-care-kit.js',
];
const COMPARED_HEADERS = ['content-type', 'powered-by', 'x-shopid'];
const SELFTEST: OfflineSite = {
  publicOrigin: 'https://selftest.example',
  dir: repoPath('fixtures', 'sites', 'selftest'),
  definition: selftest,
};

function sampleRequests(): [string, SafeFetchOptions | undefined][] {
  return SAMPLE_FIXTURES.flatMap((slug) => {
    const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug)!;
    const own = PER_SITE.map(
      ([path, options]): [string, SafeFetchOptions | undefined] => [
        `${site.publicOrigin}${path === '<entry>' ? site.entryPath : path}`,
        options,
      ],
    );
    const extra = slug === 'lumen' ? LUMEN_ONLY : [];
    return [
      ...own,
      ...extra.map((path): [string, undefined] => [
        `${site.publicOrigin}${path}`,
        undefined,
      ]),
    ];
  });
}

// What both fetches must agree on: everything but the time, and only the headers that the
// engine reads (a real server adds its own date, connection and length headers).
function comparable(result: FetchResult) {
  if (!result.ok) return { ok: false, code: result.code };
  const { finalUrl, status, body, bytes, truncated, redirects } = result;
  const headers = Object.fromEntries(
    COMPARED_HEADERS.map((name) => [name, result.headers[name] ?? null]),
  );
  return {
    ok: true,
    finalUrl,
    status,
    body,
    bytes,
    truncated,
    redirects,
    headers,
  };
}

describe('createOfflineFetch', () => {
  let server: FixtureServer;
  let real: SafeFetch;
  const offline = createOfflineFetch(sampleSites());

  beforeAll(async () => {
    server = await startFixtureServer({ sites: SAMPLE_FIXTURES });
    real = createFixtureFetch(server);
  });
  afterAll(() => server.close());

  it('answers like the fixture server for every sample request', async () => {
    for (const [url, options] of sampleRequests()) {
      const [fromServer, fromFiles] = await Promise.all([
        real(url, options),
        offline(url, options),
      ]);
      expect(fromServer.ok, url).toBe(true);
      expect(comparable(fromFiles), url).toEqual(comparable(fromServer));
    }
  });

  it('takes a non-zero time for every request it answers, and the same time every run', async () => {
    for (const [url, options] of sampleRequests()) {
      const first = await offline(url, options);
      expect(first.ms, url).toBeGreaterThan(0);
      expect((await offline(url, options)).ms, url).toBe(first.ms);
    }
  });
});

describe('createOfflineFetch on the selftest site', () => {
  const offline = createOfflineFetch([SELFTEST]);

  it('follows a redirect, and takes longer for two requests than for one', async () => {
    const moved = await offline('https://selftest.example/moved');
    expect(moved).toMatchObject({
      ok: true,
      status: 200,
      finalUrl: 'https://selftest.example/',
      redirects: ['https://selftest.example/'],
    });
    const direct = await offline('https://selftest.example/');
    expect(moved.ms).toBeGreaterThan(direct.ms);
  });

  it('asks allowUrl about each hop and names the hop it refused, a request that was sent', async () => {
    const asked: string[] = [];
    const refused = await offline('https://selftest.example/moved', {
      allowUrl: (url) => {
        asked.push(url);
        return false;
      },
    });
    expect(asked).toEqual(['https://selftest.example/']);
    expect(refused).toMatchObject({
      ok: false,
      code: 'robots-disallowed',
      url: 'https://selftest.example/',
    });
    // The first request was sent, so the report view shows this row as failed, not skipped.
    expect(refused.ms).toBeGreaterThan(0);
  });

  it('times out on a stalled response, after the request was sent', async () => {
    const stalled = await offline('https://selftest.example/stall', {
      timeoutMs: 1_000,
    });
    expect(stalled).toMatchObject({ ok: false, code: 'timeout' });
    expect(stalled.ms).toBe(1_000);
  });

  it('times out on a delay that reaches timeoutMs, and takes no longer than it', async () => {
    const started = Date.now();
    const slow = await offline('https://selftest.example/slow-page', {
      timeoutMs: 1_000,
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(slow).toEqual({ ok: false, code: 'timeout', ms: 1_000 });
  });

  it('counts a delayed response in its time without waiting for it', async () => {
    const started = Date.now();
    const slow = await offline('https://selftest.example/slow-page');
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(slow).toMatchObject({ ok: true, status: 200 });
    expect(slow.ms).toBeGreaterThan(1_500);
  });

  it("does not count a redirect's body in its time: SafeFetch discards it", async () => {
    const redirecting = createOfflineFetch([
      {
        ...SELFTEST,
        definition: {
          routes: {
            '/': { body: 'ok' },
            '/small': { status: 301, headers: { location: '/' }, body: 'x' },
            '/large': {
              status: 301,
              headers: { location: '/' },
              body: 'x'.repeat(4 * 1024 * 1024),
            },
          },
        },
      },
    ]);
    const small = await redirecting('https://selftest.example/small');
    const large = await redirecting('https://selftest.example/large');
    expect(large).toMatchObject({ ok: true, status: 200 });
    expect(large.ms).toBe(small.ms);
  });

  it('cuts the body at maxBytes', async () => {
    const cut = await offline('https://selftest.example/', { maxBytes: 10 });
    expect(cut).toMatchObject({ ok: true, truncated: true, bytes: 10 });
    expect(cut.ok && Buffer.byteLength(cut.body)).toBeLessThanOrEqual(10);
  });

  it('sends the user agent and accept headers a route can read', async () => {
    const echo = await offline('https://selftest.example/echo?q=1', {
      accept: 'text/markdown',
    });
    expect(echo.ok && JSON.parse(echo.body)).toEqual({
      path: '/echo',
      q: '1',
      accept: 'text/markdown',
    });
  });

  it('refuses what it cannot answer, in 0 ms because nothing was sent', async () => {
    expect(await offline('https://unknown.example/')).toEqual({
      ok: false,
      code: 'dns',
      ms: 0,
    });
    expect(await offline('http://127.0.0.1/')).toEqual({
      ok: false,
      code: 'blocked-url',
      ms: 0,
    });
    expect(await offline('not a url')).toEqual({
      ok: false,
      code: 'invalid-url',
      ms: 0,
    });
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await offline('https://selftest.example/', { signal: aborted.signal }),
    ).toEqual({ ok: false, code: 'timeout', ms: 0 });
  });

  it('answers 404 for a site whose folder does not exist, and never throws', async () => {
    const missing = createOfflineFetch([
      {
        publicOrigin: 'https://missing.example',
        dir: repoPath('fixtures', 'sites', 'no-such-site'),
        definition: {},
      },
    ]);
    expect(await missing('https://missing.example/')).toMatchObject({
      ok: true,
      status: 404,
    });
    const broken = createOfflineFetch([
      {
        publicOrigin: 'https://broken.example',
        dir: repoPath('fixtures', 'sites', 'no-such-site'),
        definition: {
          routes: {
            '/file': { file: 'public/none.html' },
            '/throws': () => {
              throw new Error('broken handler');
            },
          },
        },
      },
    ]);
    for (const path of ['/file', '/throws']) {
      const result = await broken(`https://broken.example${path}`);
      expect(result).toMatchObject({ ok: false, code: 'network' });
      expect(result.ms).toBeGreaterThan(0);
    }
  });

  it('opens no socket: neither file names a network module or calls fetch', async () => {
    for (const name of ['offline.ts', 'resolve.ts']) {
      const source = await readFile(repoPath('fixtures', name), 'utf8');
      for (const banned of [
        'node:http',
        'node:net',
        'node:dns',
        'undici',
        'fetch(',
      ]) {
        expect(source, `${name}: ${banned}`).not.toContain(banned);
      }
    }
  });
});
