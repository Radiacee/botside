import { describe, expect, it } from 'vitest';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './reach-indexability';

const HTML_TYPE = 'text/html; charset=utf-8';

/** A readable page with robots meta rules `meta` and, when given, an X-Robots-Tag header. */
function page(meta: string[], header?: string) {
  return makeSnapshot({
    page: {
      facts: { robotsDirectives: meta },
      result: {
        headers:
          header === undefined
            ? { 'content-type': HTML_TYPE }
            : { 'content-type': HTML_TYPE, 'x-robots-tag': header },
      },
    },
  });
}

describe('reach.indexability', () => {
  it('is unknown when the page could not be read', () => {
    for (const s of [
      makeSnapshot({ page: { result: failFetch('timeout'), facts: null } }),
      makeSnapshot({ page: { facts: null } }),
      makeSnapshot({
        page: {
          challenge: { challenged: true, vendor: 'Imperva', signal: 'x' },
        },
      }),
    ]) {
      const out = check.run(s);
      expect(out.status).toBe('unknown');
      expect(out.fixIds).toBeUndefined();
    }
  });

  describe('fail', () => {
    it('fails noindex in a robots meta tag', () => {
      const out = check.run(page(['noindex', 'nofollow']));
      expect(out.status).toBe('fail');
      expect(out.fixIds).toEqual(['noindex-removal']);
      expect(out.data).toEqual({ metaNoindex: true, headerNoindex: false });
      expect(out.summary).toMatch(/noindex/);
    });

    it('fails noindex in the X-Robots-Tag header', () => {
      const out = check.run(page([], 'noindex'));
      expect(out.status).toBe('fail');
      expect(out.fixIds).toEqual(['noindex-removal']);
      expect(out.data).toEqual({ metaNoindex: false, headerNoindex: true });
      expect(out.summary).toMatch(/X-Robots-Tag/);
    });

    it('fails noindex in both', () => {
      const out = check.run(page(['noindex'], 'noindex, nofollow'));
      expect(out.status).toBe('fail');
      expect(out.data).toEqual({ metaNoindex: true, headerNoindex: true });
    });

    it('fails none, which means noindex and nofollow', () => {
      expect(check.run(page(['none'])).status).toBe('fail');
      expect(check.run(page([], 'none')).data).toEqual({
        metaNoindex: false,
        headerNoindex: true,
      });
    });

    it('fails a header rule scoped to Googlebot', () => {
      expect(check.run(page([], 'googlebot: noindex')).status).toBe('fail');
    });
  });

  describe('warn', () => {
    it('warns about nosnippet', () => {
      const out = check.run(page(['nosnippet']));
      expect(out.status).toBe('warn');
      expect(out.summary).toMatch(/nosnippet/);
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toEqual({ metaNoindex: false, headerNoindex: false });
    });

    it('warns about max-snippet:0, in a meta tag or the header', () => {
      const meta = check.run(page(['max-snippet:0']));
      expect(meta.status).toBe('warn');
      expect(meta.summary).toMatch(/max-snippet:0/);
      expect(check.run(page([], 'max-snippet: 0')).status).toBe('warn');
    });
  });

  describe('pass', () => {
    it('passes a page without robots rules', () => {
      const out = check.run(makeSnapshot());
      expect(out.status).toBe('pass');
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toEqual({ metaNoindex: false, headerNoindex: false });
    });

    it('passes max-snippet:-1, which means no limit', () => {
      const out = check.run(
        page(['index', 'follow', 'max-snippet:-1', 'max-image-preview:large']),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/max-snippet:-1/);
    });

    it('names only the first few robots rules in the summary', () => {
      const rules = Array.from({ length: 8 }, (_, i) => `rule${i}`);
      const out = check.run(page(rules));
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/rule4 and 3 more/);
      expect(out.summary).not.toMatch(/rule5/);
      expect(out.details).toContainEqual({
        label: 'Robots meta tag',
        value: rules.join(', '),
      });
    });

    it('passes a positive snippet limit', () => {
      expect(check.run(page(['max-snippet:160'])).status).toBe('pass');
    });

    it('ignores header rules scoped to another crawler', () => {
      expect(check.run(page([], 'otherbot: noindex, nosnippet')).status).toBe(
        'pass',
      );
    });
  });
});
