import { describe, expect, it } from 'vitest';
import { failFetch, makeSnapshot, okFetch } from '@/test/helpers/snapshot';
import { check } from './reach-redirects-canonical';

const HOME = 'https://healthy.example/';

/** A readable page that ended at `finalUrl` after `redirects`, with `canonical`. */
function page(
  finalUrl: string,
  canonical: string | null,
  redirects: string[] = [],
) {
  return makeSnapshot({
    page: {
      url: finalUrl,
      result: okFetch(finalUrl, '<!doctype html>', { redirects }),
      facts: { canonical },
    },
  });
}

describe('reach.redirects-canonical', () => {
  it('is unknown when the page could not be read', () => {
    const out = check.run(
      makeSnapshot({ page: { result: failFetch('tls'), facts: null } }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('fails a final URL that is not HTTPS', () => {
    const out = check.run(page('http://healthy.example/', null));
    expect(out.status).toBe('fail');
    expect(out.summary).toContain('http://healthy.example/');
    expect(out.fixIds).toBeUndefined();
  });

  it('warns about more than two redirects', () => {
    const chain = [
      'https://healthy.example/a',
      'https://healthy.example/b',
      HOME,
    ];
    const out = check.run(page(HOME, HOME, chain));
    expect(out.status).toBe('warn');
    expect(out.summary).toMatch(/3 redirects/);
    expect(out.fixIds).toBeUndefined();
  });

  it('accepts two redirects', () => {
    const chain = ['https://healthy.example/a', HOME];
    expect(check.run(page(HOME, HOME, chain)).status).toBe('pass');
  });

  it('warns about a canonical that points at a different URL', () => {
    const out = check.run(page(HOME, 'https://healthy.example/other'));
    expect(out.status).toBe('warn');
    expect(out.summary).toContain('https://healthy.example/other');
    expect(out.fixIds).toBeUndefined();
  });

  it.each([
    ['another host', 'https://www.healthy.example/'],
    ['another scheme', 'http://healthy.example/'],
    ['another path case', 'https://healthy.example/About'],
  ])('compares the origin and path of the canonical (%s)', (_, canonical) => {
    const s = page('https://healthy.example/about', canonical);
    expect(check.run(s).status).toBe('warn');
  });

  it.each([
    ['the same URL', 'https://healthy.example/about'],
    ['a trailing slash', 'https://healthy.example/about/'],
    ['a query', 'https://healthy.example/about?ref=nav'],
    ['a fragment', 'https://healthy.example/about#team'],
    ['a default port', 'https://healthy.example:443/about'],
    ['an upper-case host', 'https://HEALTHY.example/about'],
  ])('ignores %s in the canonical', (_, canonical) => {
    const s = page('https://healthy.example/about', canonical);
    expect(check.run(s).status).toBe('pass');
  });

  it('ignores the letter case of percent escapes', () => {
    const s = page(
      'https://healthy.example/caf%C3%A9',
      'https://healthy.example/caf%c3%a9',
    );
    expect(check.run(s).status).toBe('pass');
  });

  it('compares the canonical with the final URL after a locale redirect', () => {
    const final = 'https://healthy.example/en-us/';
    const s = makeSnapshot({
      input: { url: HOME, pathAndQuery: '/' },
      page: {
        result: okFetch(final, '<!doctype html>', { redirects: [final] }),
        facts: { canonical: final },
      },
    });
    expect(check.run(s).status).toBe('pass');
  });

  it('names both problems when the chain is long and the canonical differs', () => {
    const chain = ['https://a.example/', 'https://b.example/', HOME];
    const out = check.run(page(HOME, 'https://healthy.example/other', chain));
    expect(out.status).toBe('warn');
    expect(out.summary).toMatch(/3 redirects/);
    expect(out.summary).toMatch(/canonical/);
  });

  it('passes HTTPS without redirects and a self-referencing canonical', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('pass');
    expect(out.fixIds).toBeUndefined();
  });

  it('passes a page without a canonical', () => {
    const out = check.run(page(HOME, null));
    expect(out.status).toBe('pass');
    expect(out.summary).toMatch(/no canonical/);
  });
});
