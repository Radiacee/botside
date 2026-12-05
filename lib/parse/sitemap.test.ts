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
    [
      // The body ends with `</urlset>`, but that end tag belongs to the nested urlset.
      'a root closed only by a nested end tag',
      [DECLARATION, URLSET_OPEN, ...PAGES, `${URLSET_OPEN}</urlset>`].join(
        '\n',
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

    it('leaves out an entry with a mismatched end tag', () => {
      const body = [
        DECLARATION,
        URLSET_OPEN,
        '<url><loc>https://shop.example/</url>',
        PAGES[1],
        '<url><loc>https://shop.example/con',
      ].join('\n');
      expect(read(body, { truncated: true })).toEqual({
        kind: 'urlset',
        urlCount: 1,
        childCount: 0,
        hasLastmod: true,
      });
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

  // The parser accepts any input; reading it must not exhaust the stack, whether elements
  // nest deep (cheerio's `text()` recurses once per level) or one element holds very many.
  it('reads deeply nested elements without throwing', () => {
    const depth = 10_000;
    const nested = `${'<b>'.repeat(depth)}x${'</b>'.repeat(depth)}`;
    expect(
      read(
        xml(
          URLSET_OPEN,
          `<url><loc>${nested}</loc></url>`,
          PAGES[0],
          '</urlset>',
        ),
      ),
    ).toEqual({ kind: 'urlset', urlCount: 1, childCount: 0, hasLastmod: true });
    expect(read(xml(URLSET_OPEN, `<url>${'<b>'.repeat(depth)}`))).toEqual(
      INVALID,
    );
  });

  it('reads a root with very many children without throwing', () => {
    expect(read(xml(URLSET_OPEN, '<b/>'.repeat(130_000), '</urlset>'))).toEqual(
      { kind: 'urlset', urlCount: 0, childCount: 0, hasLastmod: false },
    );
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
