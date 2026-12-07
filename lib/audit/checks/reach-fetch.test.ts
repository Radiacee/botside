import { describe, expect, it } from 'vitest';
import type { FetchErrorCode, FetchResult } from '@/lib/types';
import {
  failFetch,
  makeSnapshot,
  okFetch,
  robotsChallengedSnapshot,
} from '@/test/helpers/snapshot';
import { check } from './reach-fetch';

const URL = 'https://healthy.example/';

/** A snapshot whose page fetch ended with `result`, so the page has no facts. */
function unreadable(result: FetchResult) {
  return makeSnapshot({
    page: { result, html: null, facts: null, structured: null },
  });
}

describe('reach.fetch', () => {
  it('is unknown when robots.txt kept us from loading the page', () => {
    const out = check.run(unreadable(failFetch('robots-disallowed')));
    expect(out.status).toBe('unknown');
    expect(out.summary).toMatch(/robots\.txt/);
    expect(out.fixIds).toBeUndefined();
  });

  it('says so when robots.txt itself could not be fetched', () => {
    const s = makeSnapshot({
      robots: { state: 'unreachable', file: null },
      page: { result: failFetch('robots-disallowed'), facts: null },
    });
    const out = check.run(s);
    expect(out.status).toBe('unknown');
    expect(out.summary).toMatch(/robots\.txt could not be fetched/);
  });

  describe('a site that could not be reached', () => {
    /**
     * robots.txt ended with `result`, so robots.txt is unreachable and collection, following
     * RFC 9309, did not request the page.
     */
    function robotsEnded(result: FetchResult) {
      return makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          ...makeSnapshot().records,
          robots: { id: 'robots', url: `${URL}robots.txt`, result },
        },
        page: {
          result: { ok: false, code: 'robots-disallowed', url: URL, ms: 0 },
          html: null,
          facts: null,
          structured: null,
        },
      });
    }

    it.each<[FetchErrorCode, RegExp]>([
      ['dns', /^The site's domain name could not be found/],
      ['blocked-address', /^The site's domain points to a private/],
      ['tls', /^The secure connection to the site failed/],
      ['network', /^The connection to the site failed/],
    ])(
      'fails as the page request would have, when robots.txt failed with %s',
      (code, wording) => {
        const out = check.run(robotsEnded(failFetch(code)));
        expect(out.status).toBe('fail');
        expect(out.summary).toMatch(wording);
        expect(out.summary).not.toMatch(/robots\.txt/);
        expect(out.details).toContainEqual({ label: 'Error', value: code });
        expect(out.fixIds).toBeUndefined();
      },
    );

    it.each<[string, FetchResult]>([
      ['timed out', failFetch('timeout')],
      ['answered 503', okFetch(`${URL}robots.txt`, 'Busy', { status: 503 })],
      ['answered 429', okFetch(`${URL}robots.txt`, 'Slow', { status: 429 })],
    ])('keeps a robots.txt that %s a robots.txt finding', (_, result) => {
      const out = check.run(robotsEnded(result));
      expect(out.status).toBe('unknown');
      expect(out.summary).toMatch(/robots\.txt could not be fetched/);
    });
  });

  describe('a redirect that robots.txt disallowed', () => {
    /** The audited /go, whose redirect to `target` robots.txt refused. */
    function refusedRedirect(target: string) {
      return makeSnapshot({
        input: { url: `${URL}go`, pathAndQuery: '/go' },
        page: {
          url: `${URL}go`,
          result: {
            ok: false,
            code: 'robots-disallowed',
            url: target,
            ms: 40,
          },
          html: null,
          facts: null,
          structured: null,
        },
      });
    }

    it('says the page redirects to a URL robots.txt disallows, and names it', () => {
      const target = `${URL}blocked/page`;
      const out = check.run(refusedRedirect(target));
      expect(out.status).toBe('unknown');
      expect(out.fixIds).toBeUndefined();
      expect(out.summary).toMatch(
        /redirects to a URL that this site's robots\.txt disallows for Botside/,
      );
      expect(out.summary).toMatch(/did not follow the redirect/);
      expect(out.details).toContainEqual({
        label: 'Redirect target',
        value: target,
      });
    });

    it('clips a long redirect target', () => {
      const target = `${URL}blocked/${'a'.repeat(500)}`;
      const value = check
        .run(refusedRedirect(target))
        .details?.find((d) => d.label === 'Redirect target')?.value;
      expect(value?.startsWith(`${URL}blocked/`)).toBe(true);
      expect(value?.length).toBeLessThanOrEqual(160);
      expect(value?.endsWith('…')).toBe(true);
    });

    it('keeps saying the page is disallowed when robots.txt refused the page itself', () => {
      const out = check.run(refusedRedirect(`${URL}go`));
      expect(out.summary).toMatch(/disallows this page/);
      expect(out.details?.some((d) => d.label === 'Redirect target')).toBe(
        false,
      );
    });
  });

  it.each<FetchErrorCode>(['budget-exceeded', 'self-scan'])(
    'is unknown when our own limits kept us from loading the page (%s)',
    (code) => {
      const out = check.run(unreadable(failFetch(code)));
      expect(out.status).toBe('unknown');
      expect(out.fixIds).toBeUndefined();
    },
  );

  it('warns about a bot challenge, naming the vendor and the verified-crawler caveat', () => {
    const s = makeSnapshot({
      page: {
        result: okFetch(URL, '<title>Just a moment...</title>', {
          status: 403,
          headers: { 'cf-mitigated': 'challenge' },
        }),
        facts: null,
        challenge: {
          challenged: true,
          vendor: 'Cloudflare',
          signal: 'header cf-mitigated: challenge',
        },
      },
    });
    const out = check.run(s);
    expect(out.status).toBe('warn');
    expect(out.fixIds).toEqual(['bot-challenge']);
    expect(out.summary).toMatch(/Cloudflare/);
    expect(out.summary).toMatch(
      /verified AI crawlers may be treated differently/,
    );
    expect(out.details).toContainEqual({
      label: 'Challenge signal',
      value: 'header cf-mitigated: challenge',
    });
  });

  it('warns about a bot challenge that answered for robots.txt, which kept Botside from the page', () => {
    const out = check.run(robotsChallengedSnapshot());
    expect(out.status).toBe('warn');
    expect(out.fixIds).toEqual(['bot-challenge']);
    expect(out.summary).toBe(
      "Vercel answered BotsideBot with a bot challenge instead of this site's robots.txt, so Botside could not read the site's rules and did not load the page; unverified crawlers are likely challenged the same way, and verified AI crawlers may be treated differently.",
    );
    expect(out.details).toEqual([
      { label: 'Request', value: 'https://healthy.example/robots.txt' },
      {
        label: 'Challenge signal',
        value: 'header x-vercel-mitigated: challenge',
      },
      { label: 'HTTP status', value: '429' },
      { label: 'Time', value: '12 ms' },
    ]);
  });

  it('warns about a challenge whose vendor is unknown, such as rate limiting', () => {
    const s = makeSnapshot({
      page: {
        result: okFetch(URL, 'Slow down', { status: 429 }),
        facts: null,
        challenge: { challenged: true, vendor: null, signal: 'status 429' },
      },
    });
    const out = check.run(s);
    expect(out.status).toBe('warn');
    expect(out.fixIds).toEqual(['bot-challenge']);
    expect(out.summary).toMatch(
      /verified AI crawlers may be treated differently/,
    );
    expect(out.summary).not.toMatch(/null/);
  });

  it('passes a 2xx HTML page with facts', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('pass');
    expect(out.summary).toMatch(/HTTP 200/);
    expect(out.fixIds).toBeUndefined();
    const noContent = check.run(
      makeSnapshot({ page: { result: { status: 204 } } }),
    );
    expect(noContent.status).toBe('pass');
  });

  it.each([
    [404, /HTTP 404/],
    [410, /HTTP 410/],
    [500, /HTTP 500/],
    [503, /HTTP 503/],
  ])('fails an HTTP %i response', (status, summary) => {
    const out = check.run(unreadable(okFetch(URL, 'Error page', { status })));
    expect(out.status).toBe('fail');
    expect(out.summary).toMatch(summary);
    expect(out.fixIds).toBeUndefined();
  });

  it('fails a redirect that could not be followed', () => {
    const out = check.run(unreadable(okFetch(URL, '', { status: 300 })));
    expect(out.status).toBe('fail');
    expect(out.summary).toMatch(/HTTP 300/);
  });

  it('fails a 2xx response that is not an HTML page', () => {
    const out = check.run(
      unreadable(
        okFetch(URL, '{"ok":true}', {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    expect(out.status).toBe('fail');
    expect(out.summary).toMatch(/not an HTML page/);
    expect(out.summary).toMatch(/application\/json/);
    expect(out.summary).not.toMatch(/\ba application/);
  });

  const failures: FetchErrorCode[] = [
    'invalid-url',
    'blocked-url',
    'dns',
    'blocked-address',
    'timeout',
    'too-many-redirects',
    'tls',
    'network',
    'bad-content-type',
  ];

  it.each(failures)('fails a %s fetch failure', (code) => {
    const out = check.run(unreadable(failFetch(code)));
    expect(out.status).toBe('fail');
    expect(out.fixIds).toBeUndefined();
    expect(out.details).toContainEqual({ label: 'Error', value: code });
  });

  it('words each fetch failure on its own', () => {
    const summaries = failures.map(
      (code) => check.run(unreadable(failFetch(code))).summary,
    );
    expect(new Set(summaries).size).toBe(failures.length);
  });
});
