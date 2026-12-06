import { describe, expect, it } from 'vitest';
import type { FetchResult } from '@/lib/types';
import { failFetch, makeSnapshot, okFetch } from '@/test/helpers/snapshot';
import { check } from './reach-sitemap';

const SITEMAP_URL = 'https://healthy.example/sitemap.xml';

/** `records` holding a sitemap fetch that ended with `result`. */
function record(result: FetchResult) {
  return { sitemap: { id: 'sitemap' as const, url: SITEMAP_URL, result } };
}

describe('reach.sitemap', () => {
  it('is unknown when the sitemap could not be determined', () => {
    const out = check.run(makeSnapshot({ sitemap: null }));
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('names a compressed sitemap by what it is, not as a web page', () => {
    const url = 'https://healthy.example/sitemap.xml.gz';
    const out = check.run(
      makeSnapshot({
        sitemap: null,
        records: {
          sitemap: {
            id: 'sitemap',
            url,
            result: failFetch('bad-content-type', 200),
          },
        },
      }),
    );
    expect(out.status).toBe('unknown');
    expect(out.summary).toContain(url);
    expect(out.summary).toMatch(/compressed/);
    expect(out.summary).not.toMatch(/web page/);
  });

  describe('pass', () => {
    it('passes a URL set that lists URLs', () => {
      const out = check.run(makeSnapshot());
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/3 URLs/);
      expect(out.summary).toContain(SITEMAP_URL);
      expect(out.fixIds).toBeUndefined();
    });

    it('notes a missing lastmod', () => {
      const out = check.run(
        makeSnapshot({ sitemap: { urlCount: 1, hasLastmod: false } }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/1 URL\b/);
      expect(out.summary).toMatch(/last-modified/);
    });

    it('passes a sitemap index that lists sitemaps', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: { kind: 'index', urlCount: 0, childCount: 4 },
        }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/4 sitemaps/);
    });

    // An index's dates belong to the sitemaps it lists, and only the index is fetched, so
    // they say nothing about pages.
    it('says that the dates of an index tell which listed sitemaps changed', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: {
            kind: 'index',
            urlCount: 0,
            childCount: 4,
            hasLastmod: true,
          },
        }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/which of them changed/);
      expect(out.summary).not.toMatch(/pages/);
    });

    it('says only that an index without dates leaves its sitemaps to be opened', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: {
            kind: 'index',
            urlCount: 0,
            childCount: 4,
            hasLastmod: false,
          },
        }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/without last-modified dates/);
      expect(out.summary).toMatch(/which of them changed/);
      expect(out.summary).not.toMatch(/pages/);
    });

    it('gives a count from a cut-off sitemap as a lower bound', () => {
      const s = makeSnapshot({
        sitemap: { urlCount: 9_000 },
        records: record(
          okFetch(SITEMAP_URL, '<urlset>…', {
            headers: { 'content-type': 'application/xml' },
            truncated: true,
          }),
        ),
      });
      expect(check.run(s).summary).toMatch(/at least 9,000 URLs/);
    });
  });

  describe('warn', () => {
    it('warns about a sitemap that could not be read', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: record(okFetch(SITEMAP_URL, '<!doctype html><p>Hi</p>')),
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['sitemap']);
      expect(out.summary).toMatch(/could not be read as a sitemap/);
    });

    it('warns about a missing sitemap', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: record(okFetch(SITEMAP_URL, 'Not found', { status: 404 })),
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['sitemap']);
      expect(out.summary).toMatch(/No sitemap was found/);
      expect(out.summary).toContain(SITEMAP_URL);
    });

    it('says when robots.txt lists the missing sitemap', () => {
      const out = check.run(
        makeSnapshot({
          robots: { state: 'ok', file: { sitemaps: [SITEMAP_URL] } },
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: record(okFetch(SITEMAP_URL, 'Gone', { status: 410 })),
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.summary).toMatch(/robots\.txt/);
    });

    it('knows the missing sitemap as the robots.txt line collection read it from', () => {
      // Collection requests a listed sitemap normalised: lower-case host, no fragment.
      const out = check.run(
        makeSnapshot({
          robots: {
            state: 'ok',
            file: { sitemaps: ['https://HEALTHY.example/sitemap.xml#top'] },
          },
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: record(okFetch(SITEMAP_URL, 'Not found', { status: 404 })),
        }),
      );
      expect(out.summary).toBe(
        `robots.txt lists a sitemap at ${SITEMAP_URL}, but nothing was found there, so crawlers that follow it get no list of the site's pages.`,
      );
    });

    it('does not take /sitemap.xml for a listed sitemap when robots.txt lists none it accepts', () => {
      const out = check.run(
        makeSnapshot({
          robots: { state: 'ok', file: { sitemaps: ['/sitemap.xml'] } },
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: record(okFetch(SITEMAP_URL, 'Not found', { status: 404 })),
        }),
      );
      expect(out.summary).toMatch(/^No sitemap was found at /);
    });

    it('warns about a URL set without URLs', () => {
      const out = check.run(makeSnapshot({ sitemap: { urlCount: 0 } }));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['sitemap']);
      expect(out.summary).toMatch(/no URLs/);
    });

    it('warns about a sitemap index without sitemaps', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: { kind: 'index', urlCount: 0, childCount: 0 },
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['sitemap']);
      expect(out.summary).toMatch(/no sitemaps/);
    });

    it('still words an invalid sitemap without a fetch record', () => {
      const out = check.run(
        makeSnapshot({
          sitemap: { kind: 'invalid', urlCount: 0, childCount: 0 },
          records: {},
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.summary.length).toBeGreaterThan(20);
    });
  });
});
