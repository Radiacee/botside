import { describe, expect, it } from 'vitest';
import type { FetchOk, FetchResult, SitemapFacts } from '@/lib/types';
import { failFetch, okFetch } from '@/test/helpers/snapshot';
import { sitemapFromFetch } from './sitemap';

const SITEMAP_URL = 'https://shop.example/sitemap.xml';
const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const NAMESPACE = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
const URLSET_OPEN = `<urlset ${NAMESPACE}>`;
const INDEX_OPEN = `<sitemapindex ${NAMESPACE}>`;
const INVALID: SitemapFacts = {
  kind: 'invalid',
  urlCount: 0,
  childCount: 0,
  hasLastmod: false,
};

const PAGES = [
  '<url><loc>https://shop.example/</loc><lastmod>2026-11-30</lastmod></url>',
  '<url><loc>https://shop.example/about</loc><lastmod>2026-11-29</lastmod></url>',
  '<url><loc>https://shop.example/journal</loc><lastmod>2026-11-28</lastmod></url>',
];
const CHILDREN = [
  '<sitemap><loc>https://shop.example/sitemap_products_1.xml</loc></sitemap>',
  '<sitemap><loc>https://shop.example/sitemap_pages_1.xml</loc></sitemap>',
];

/** A sitemap document: the XML declaration, then one line per item. */
function xml(...lines: string[]): string {
  return [DECLARATION, ...lines, ''].join('\n');
}

const URLSET = xml(URLSET_OPEN, ...PAGES, '</urlset>');
const INDEX = xml(INDEX_OPEN, ...CHILDREN, '</sitemapindex>');
const HTML =
  '<!doctype html>\n<html lang="en"><head><title>Shop</title></head><body><p>Hello</p></body></html>';

/** A 200 `application/xml` response, unless `init` says otherwise. */
function xmlFetch(body: string, init?: Partial<FetchOk>): FetchOk {
  return okFetch(SITEMAP_URL, body, {
    headers: { 'content-type': 'application/xml' },
    ...init,
  });
}

function read(body: string, init?: Partial<FetchOk>): SitemapFacts | null {
  return sitemapFromFetch(xmlFetch(body, init));
}

describe('sitemapFromFetch', () => {
  it('counts the URLs of a urlset and notes lastmod', () => {
    expect(read(URLSET)).toEqual({
      kind: 'urlset',
      urlCount: 3,
      childCount: 0,
      hasLastmod: true,
    });
  });

  it('counts the child sitemaps of an index', () => {
    expect(read(INDEX)).toEqual({
      kind: 'index',
      urlCount: 0,
      childCount: 2,
      hasLastmod: false,
    });
  });

  it('notes lastmod in an index', () => {
    const dated =
      '<sitemap><loc>https://shop.example/sitemap_blogs_1.xml</loc><lastmod>2026-11-30</lastmod></sitemap>';
    expect(
      read(xml(INDEX_OPEN, ...CHILDREN, dated, '</sitemapindex>')),
    ).toEqual({ kind: 'index', urlCount: 0, childCount: 3, hasLastmod: true });
  });

  it('notes a urlset without lastmod', () => {
    const body = xml(
      URLSET_OPEN,
      '<url><loc>https://shop.example/</loc></url>',
      '<url><loc>https://shop.example/about</loc><lastmod> </lastmod></url>',
      '</urlset>',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 2,
      childCount: 0,
      hasLastmod: false,
    });
  });

  it('counts only entries with a loc', () => {
    const body = xml(
      URLSET_OPEN,
      '<url><loc>https://shop.example/</loc></url>',
      '<url><lastmod>2026-11-30</lastmod></url>',
      '<url><loc> </loc><lastmod>2026-11-30</lastmod></url>',
      '<url><loc/></url>',
      '</urlset>',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 1,
      childCount: 0,
      hasLastmod: false,
    });
  });

  it('reads a loc only from the text directly inside it', () => {
    const body = xml(
      URLSET_OPEN,
      '<url><loc><b>https://shop.example/</b></loc></url>',
      PAGES[0],
      '</urlset>',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 1,
      childCount: 0,
      hasLastmod: true,
    });
  });

  it('reads a loc in a CDATA section', () => {
    const body = xml(
      URLSET_OPEN,
      '<url><loc><![CDATA[https://shop.example/search?q=mug&page=2]]></loc></url>',
      '</urlset>',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 1,
      childCount: 0,
      hasLastmod: false,
    });
  });

  it('reads past extension elements', () => {
    const body = xml(
      `<urlset ${NAMESPACE} xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">`,
      '<url><loc>https://shop.example/</loc><xhtml:link rel="alternate" hreflang="fr" href="https://shop.example/fr/"/><image:image><image:loc>https://shop.example/a.jpg</image:loc></image:image></url>',
      '<url><image:image><image:loc>https://shop.example/b.jpg</image:loc></image:image></url>',
      '</urlset>',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 1,
      childCount: 0,
      hasLastmod: false,
    });
  });

  it('reads past comments, processing instructions and a doctype', () => {
    const body = xml(
      '<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>',
      '<!DOCTYPE urlset>',
      URLSET_OPEN,
      '<!-- <url><loc>https://shop.example/draft</loc></url> -->',
      ...PAGES,
      '</urlset>',
      '<!-- generated 2026-11-30 -->',
    );
    expect(read(body)).toEqual({
      kind: 'urlset',
      urlCount: 3,
      childCount: 0,
      hasLastmod: true,
    });
  });

  it('reads a urlset without entries', () => {
    expect(read(xml(URLSET_OPEN, '</urlset>'))).toEqual({
      kind: 'urlset',
      urlCount: 0,
      childCount: 0,
      hasLastmod: false,
    });
  });

  it('reads the body whatever its content type', () => {
    expect(sitemapFromFetch(okFetch(SITEMAP_URL, URLSET))).toEqual({
      kind: 'urlset',
      urlCount: 3,
      childCount: 0,
      hasLastmod: true,
    });
  });

  it.each([
    ['an HTML page', HTML],
    ['plain text', 'Sitemap coming soon'],
    ['JSON', '{"error":"Not found"}'],
    ['an empty body', ''],
    ['another XML document', xml('<Error><Code>NoSuchKey</Code></Error>')],
    [
      'a root named like an object property',
      xml(`<toString>${CHILDREN[0]}</toString>`),
    ],
    ['text before the root', `Warning: Undefined variable $post\n${URLSET}`],
    [
      'text after the declaration',
      xml(
        'Warning: Undefined variable $post',
        URLSET_OPEN,
        ...PAGES,
        '</urlset>',
      ),
    ],
    ['text after the root', `${URLSET}Generated in 0.21 s\n`],
    ['a second root', `${URLSET}${URLSET_OPEN}</urlset>`],
    ['a root that never closes', xml(URLSET_OPEN, ...PAGES)],
    [
      'an entry that never closes',
      xml(URLSET_OPEN, '<url><loc>https://shop.example/</loc>', '</urlset>'),
    ],
    [
      'a mismatched end tag',
      xml(URLSET_OPEN, '<url><loc>https://shop.example/</url>', '</urlset>'),
    ],
    ['a stray end tag', xml(URLSET_OPEN, ...PAGES, '</url>', '</urlset>')],
    [
      // The body ends with `</urlset>`, but that end tag belongs to the nested urlset.
      'a root closed only by a nested end tag',
      [DECLARATION, URLSET_OPEN, ...PAGES, `${URLSET_OPEN}</urlset>`].join(
        '\n',
      ),
    ],
    [
      'an unquoted attribute',
      xml(
        '<urlset xmlns=http://www.sitemaps.org/schemas/sitemap/0.9>',
        ...PAGES,
        '</urlset>',
      ),
    ],
  ])('reads %s as invalid', (_, body) => {
    expect(read(body)).toEqual(INVALID);
  });

  describe('a truncated body', () => {
    // The fetcher stopped at its size limit, so the root never closes.
    const START = [DECLARATION, URLSET_OPEN, ...PAGES].join('\n');

    it.each([
      ['inside a loc', `${START}\n<url><loc>https://shop.example/cont`],
      [
        'inside an end tag',
        `${START}\n<url><loc>https://shop.example/contact</loc></ur`,
      ],
      [
        'before an entry closes',
        `${START}\n<url><loc>https://shop.example/contact</loc><lastmod>2026-11-27</lastmod>`,
      ],
      ['inside a comment', `${START}\n<!-- generated by`],
      ['right after an entry', START],
    ])('counts the entries closed before a cut %s', (_, body) => {
      expect(read(body, { truncated: true })).toEqual({
        kind: 'urlset',
        urlCount: 3,
        childCount: 0,
        hasLastmod: true,
      });
    });

    it('notes lastmod only in complete entries', () => {
      const body = [
        DECLARATION,
        URLSET_OPEN,
        '<url><loc>https://shop.example/</loc></url>',
        '<url><loc>https://shop.example/about</loc><lastmod>2026-11-29</lastm',
      ].join('\n');
      expect(read(body, { truncated: true })).toEqual({
        kind: 'urlset',
        urlCount: 1,
        childCount: 0,
        hasLastmod: false,
      });
    });

    it.each([
      ['a mismatched end tag', '<url><loc>https://shop.example/a</url>'],
      ['a malformed tag', '<url loc=https://shop.example/a></url>'],
    ])('reads %s before the cut as invalid', (_, malformed) => {
      const body = [
        DECLARATION,
        URLSET_OPEN,
        PAGES[0],
        malformed,
        PAGES[1],
        '<url><loc>https://shop.example/con',
      ].join('\n');
      expect(read(body, { truncated: true })).toEqual(INVALID);
    });

    it('counts the complete children of an index', () => {
      const body = [
        DECLARATION,
        INDEX_OPEN,
        ...CHILDREN,
        '<sitemap><loc>https://shop.example/sitemap_blogs_1.xml</loc><lastmod>2026-11-',
      ].join('\n');
      expect(read(body, { truncated: true })).toEqual({
        kind: 'index',
        urlCount: 0,
        childCount: 2,
        hasLastmod: false,
      });
    });

    it('needs one complete entry', () => {
      const body = [
        DECLARATION,
        URLSET_OPEN,
        '<url><loc>https://shop.example/</loc',
      ].join('\n');
      expect(read(body, { truncated: true })).toEqual(INVALID);
    });

    it('still reads an HTML page as invalid', () => {
      expect(read(HTML.slice(0, 60), { truncated: true })).toEqual(INVALID);
    });
  });

  // Search engines accept RSS 2.0 and Atom feeds as sitemaps.
  describe('a feed', () => {
    const DATED_ITEM =
      '<item><title>New mugs</title><link>https://shop.example/journal/new-mugs</link><pubDate>Mon, 30 Nov 2026 09:00:00 GMT</pubDate></item>';
    const ITEM =
      '<item><title>Studio notes</title><link>https://shop.example/journal/studio-notes</link></item>';
    const DATED_ENTRY =
      '<entry><title>New mugs</title><link href="https://shop.example/journal/new-mugs"/><updated>2026-11-30T09:00:00Z</updated></entry>';
    const ENTRY =
      '<entry><title>Studio notes</title><link href="https://shop.example/journal/studio-notes"/></entry>';

    function rss(...items: string[]): string {
      return xml(
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        '<channel>',
        '<title>Shop journal</title>',
        '<link>https://shop.example/journal</link>',
        '<atom:link href="https://shop.example/journal.rss" rel="self" type="application/rss+xml"/>',
        ...items,
        '</channel>',
        '</rss>',
      );
    }

    function atom(...entries: string[]): string {
      return xml(
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        '<title>Shop journal</title>',
        '<updated>2026-11-30T09:00:00Z</updated>',
        ...entries,
        '</feed>',
      );
    }

    it('counts the items of an RSS feed and notes pubDate', () => {
      expect(read(rss(DATED_ITEM, ITEM))).toEqual({
        kind: 'urlset',
        urlCount: 2,
        childCount: 0,
        hasLastmod: true,
      });
    });

    it('notes an RSS feed without pubDate', () => {
      expect(read(rss(ITEM, ITEM))).toEqual({
        kind: 'urlset',
        urlCount: 2,
        childCount: 0,
        hasLastmod: false,
      });
    });

    it('counts the entries of an Atom feed and notes updated', () => {
      expect(read(atom(DATED_ENTRY, ENTRY, ENTRY))).toEqual({
        kind: 'urlset',
        urlCount: 3,
        childCount: 0,
        hasLastmod: true,
      });
    });

    it('dates an Atom feed by its entries only', () => {
      expect(read(atom(ENTRY, ENTRY))).toEqual({
        kind: 'urlset',
        urlCount: 2,
        childCount: 0,
        hasLastmod: false,
      });
    });

    it('counts the items closed before a cut', () => {
      const body = rss(DATED_ITEM, ITEM);
      expect(
        read(body.slice(0, body.indexOf('Studio')), { truncated: true }),
      ).toEqual({
        kind: 'urlset',
        urlCount: 1,
        childCount: 0,
        hasLastmod: true,
      });
    });
  });

  describe('a text sitemap', () => {
    /** A 200 `text/plain` response, unless `init` says otherwise. */
    function readText(
      body: string,
      init?: Partial<FetchOk>,
    ): SitemapFacts | null {
      return sitemapFromFetch(
        okFetch(SITEMAP_URL, body, {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          ...init,
        }),
      );
    }

    it('counts one URL per line', () => {
      const body =
        'https://shop.example/\r\nhttps://shop.example/about\n\n  http://shop.example/journal  \n';
      expect(readText(body)).toEqual({
        kind: 'urlset',
        urlCount: 3,
        childCount: 0,
        hasLastmod: false,
      });
    });

    it('drops the line a cut may have stopped mid-URL', () => {
      const body =
        'https://shop.example/\nhttps://shop.example/about\nhttps://shop.exa';
      expect(readText(body, { truncated: true })).toEqual({
        kind: 'urlset',
        urlCount: 2,
        childCount: 0,
        hasLastmod: false,
      });
    });

    it.each([
      ['an empty body', ''],
      ['a blank body', ' \n\r\n'],
      ['a line that is not a URL', 'https://shop.example/\nOur sitemap\n'],
      ['a relative URL', 'https://shop.example/\n/about\n'],
      ['a URL of another scheme', 'ftp://shop.example/catalog.csv\n'],
    ])('reads %s as invalid', (_, body) => {
      expect(readText(body)).toEqual(INVALID);
    });
  });

  describe('hostile input', () => {
    // A body as large as the fetcher allows must read in time that grows with its
    // length, not with how deeply its elements nest.
    const LIMIT = 512 * 1024;
    const PAGE =
      '<url><loc>https://shop.example/products/mug</loc><lastmod>2026-11-30</lastmod></url>';
    const pages = Math.floor((LIMIT - 200) / PAGE.length);
    const depth = Math.floor((LIMIT - 400) / '<b></b>'.length);

    it.each<[string, string, Partial<FetchOk>, SitemapFacts]>([
      [
        'unclosed tags',
        `${URLSET_OPEN}${'<b>'.repeat(Math.floor((LIMIT - 100) / 3))}`,
        { truncated: true },
        INVALID,
      ],
      [
        'deeply nested tags',
        xml(
          URLSET_OPEN,
          PAGES[0],
          `<url>${'<b>'.repeat(depth)}${'</b>'.repeat(depth)}</url>`,
          '</urlset>',
        ),
        {},
        { kind: 'urlset', urlCount: 1, childCount: 0, hasLastmod: true },
      ],
      [
        'a valid urlset',
        xml(URLSET_OPEN, PAGE.repeat(pages), '</urlset>'),
        {},
        { kind: 'urlset', urlCount: pages, childCount: 0, hasLastmod: true },
      ],
    ])('reads 512 KiB of %s in under 500 ms', (_, body, init, facts) => {
      const start = performance.now();
      const result = read(body, init);
      const elapsed = performance.now() - start;
      expect(result).toEqual(facts);
      expect(elapsed).toBeLessThan(500);
    });
  });

  it.each([404, 410])('reads a %i as no sitemap', (status) => {
    expect(
      read('Not found', { status, headers: { 'content-type': 'text/plain' } }),
    ).toEqual(INVALID);
  });

  it.each<[string, FetchResult | null]>([
    ['no fetch', null],
    ['a failed fetch', failFetch('timeout')],
    ['a fetch robots.txt disallowed', failFetch('robots-disallowed')],
    ['a server error', xmlFetch('Unavailable', { status: 503 })],
    ['a forbidden sitemap', xmlFetch(URLSET, { status: 403 })],
  ])('cannot tell from %s', (_, result) => {
    expect(sitemapFromFetch(result)).toBeNull();
  });
});
