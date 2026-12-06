import { assertType, describe, expect, it } from 'vitest';
import type { FetchRecord, PageSnapshot, Snapshot } from '@/lib/types';
import {
  failFetch,
  makePage,
  makeSnapshot,
  okFetch,
  type DeepPartial,
} from './snapshot';

describe('okFetch', () => {
  it('describes a 200 HTML response', () => {
    expect(okFetch('https://a.example/', '<p>hi</p>')).toEqual({
      ok: true,
      finalUrl: 'https://a.example/',
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: '<p>hi</p>',
      bytes: 9,
      truncated: false,
      redirects: [],
      ms: 12,
    });
  });

  it('counts bytes and takes overrides', () => {
    expect(okFetch('https://a.example/', 'café').bytes).toBe(5);
    expect(
      okFetch('https://a.example/', 'gone', { status: 404 }),
    ).toMatchObject({ status: 404, body: 'gone' });
  });
});

describe('failFetch', () => {
  it('describes a transport or policy failure', () => {
    expect(failFetch('timeout')).toEqual({
      ok: false,
      code: 'timeout',
      ms: 12,
    });
    expect(failFetch('bad-content-type', 200)).toEqual({
      ok: false,
      code: 'bad-content-type',
      status: 200,
      ms: 12,
    });
  });
});

describe('makeSnapshot', () => {
  it('describes a healthy content page by default', () => {
    const s = makeSnapshot();
    expect(s.input.url).toBe('https://healthy.example/');
    expect(s.detection).toMatchObject({ platform: 'html', confidence: 'low' });
    expect([s.siteType, s.pageType]).toEqual(['site', 'home']);
    expect(s.robots).toEqual({ state: 'absent', file: null });
    expect(s.page.result).toMatchObject({ ok: true, status: 200 });
    expect(s.page.challenge.challenged).toBe(false);
    expect(s.page.structured).toEqual({
      blocks: [],
      nodes: [],
      microdataTypes: [],
    });
    expect(s.productPage).toBeNull();
    expect(s.sitemap).toMatchObject({ kind: 'urlset', hasLastmod: true });
    expect([s.llms.state, s.ucp.state]).toEqual(['absent', 'absent']);
    expect(s.markdown.state).toBe('unsupported');
    expect(s.widgets.reviewLoaders).toEqual([]);
  });

  it('gives the default page its metadata in the head and 400 words', () => {
    const facts = makeSnapshot().page.facts;
    expect(facts?.title).toBeTruthy();
    expect(facts?.metaDescription).toBeTruthy();
    expect(Object.keys(facts?.og ?? {})).toEqual(
      expect.arrayContaining([
        'og:title',
        'og:description',
        'og:image',
        'og:type',
        'og:url',
      ]),
    );
    expect(facts?.metaInBody).toEqual([]);
    expect(facts?.h1).toHaveLength(1);
    expect(facts?.landmarks.main).toBe(1);
    expect(facts?.lang).toBe('en');
    expect(facts?.wordCount).toBe(400);
    expect(facts?.visibleText.split(/\s+/)).toHaveLength(400);
    expect(facts?.images.withAlt).toBe(facts?.images.total);
  });

  it('deep-merges overrides and replaces arrays', () => {
    const s = makeSnapshot({
      pageType: 'other',
      page: { facts: { h1: ['A', 'B'], landmarks: { main: 0 } } },
    });
    expect(s.pageType).toBe('other');
    expect(s.page.facts?.h1).toEqual(['A', 'B']);
    expect(s.page.facts?.landmarks).toEqual({
      main: 0,
      nav: 1,
      header: 1,
      footer: 1,
    });
    expect(s.page.facts?.lang).toBe('en');
  });

  it('replaces a successful fetch with a failure instead of merging them', () => {
    expect(makePage({ result: failFetch('timeout') }).result).toEqual(
      failFetch('timeout'),
    );
    expect(makePage({ result: { status: 404 } }).result).toMatchObject({
      ok: true,
      status: 404,
    });
  });

  it('merges a fetch override whose ok is undefined, as undefined is ignored', () => {
    expect(makePage({ result: { ok: undefined, status: 404 } }).result).toEqual(
      { ...makePage().result, status: 404 },
    );
  });

  it('accepts null where the contract allows it', () => {
    const s = makeSnapshot({ sitemap: null, page: { facts: null } });
    expect(s.sitemap).toBeNull();
    expect(s.page.facts).toBeNull();
  });

  it('builds a sampled product page on top of the default page', () => {
    const url = 'https://healthy.example/products/mug';
    const s = makeSnapshot({ pageType: 'home', productPage: { url } });
    expect(s.productPage?.url).toBe(url);
    expect(s.productPage?.facts).toEqual(s.page.facts);
  });

  it('builds the defaults afresh on every call', () => {
    makeSnapshot().page.facts?.h1.push('extra');
    expect(makeSnapshot().page.facts?.h1).toHaveLength(1);
  });
});

describe('partial overrides', () => {
  const blankProduct = {
    nodeType: 'Product',
    name: null,
    images: [],
    description: null,
    brand: null,
    sku: null,
    gtin: null,
    mpn: null,
    offers: [],
    rating: null,
    reviewCount: 0,
  };

  it('complete a product from a blank one', () => {
    const product = makePage({ product: { name: 'Mug', brand: null } }).product;
    expect(product).toEqual({ ...blankProduct, name: 'Mug' });
    expect(product?.offers).toEqual([]);
    expect(product?.gtin).toBeNull();
  });

  it('complete a rating, on the input page and the sampled product page', () => {
    expect(
      makePage({ product: { rating: { value: 4.5 } } }).product?.rating,
    ).toEqual({ value: 4.5, count: null });
    const s = makeSnapshot({
      productPage: { product: { name: 'Mug', rating: { count: 12 } } },
    });
    expect(s.productPage?.product).toEqual({
      ...blankProduct,
      name: 'Mug',
      rating: { value: null, count: 12 },
    });
  });

  it('complete a robots file and agents.md', () => {
    const s = makeSnapshot({
      robots: { state: 'ok', file: { groups: [] } },
      agentsMd: { state: 'present' },
    });
    expect(s.robots).toEqual({
      state: 'ok',
      file: { groups: [], sitemaps: [] },
    });
    expect(s.agentsMd).toEqual({
      state: 'present',
      hasTitle: false,
      linkCount: 0,
      bytes: 0,
    });
  });

  it('merge facts, structured data and the sitemap onto their defaults', () => {
    const facts = makePage().facts;
    const s = makeSnapshot({
      page: {
        facts: { title: null },
        structured: { microdataTypes: ['Product'] },
      },
      productPage: { facts: { h1: [] }, structured: { blocks: [] } },
      sitemap: { kind: 'index', childCount: 2 },
    });
    expect(s.page.facts).toEqual({ ...facts, title: null });
    expect(s.page.structured).toEqual({
      blocks: [],
      nodes: [],
      microdataTypes: ['Product'],
    });
    expect(s.productPage?.facts).toEqual({ ...facts, h1: [] });
    expect(s.productPage?.structured).toEqual({
      blocks: [],
      nodes: [],
      microdataTypes: [],
    });
    expect(s.sitemap).toEqual({
      kind: 'index',
      urlCount: 3,
      childCount: 2,
      hasLastmod: true,
    });
  });

  it('replace key-value maps whole, so a test can drop keys', () => {
    const page = makePage({
      facts: { og: {}, htmlAttrs: { 'data-theme': 'dark' } },
      result: { headers: { 'x-robots-tag': 'noindex' } },
    });
    expect(page.facts?.og).toEqual({});
    expect(page.facts?.htmlAttrs).toEqual({ 'data-theme': 'dark' });
    expect(page.result.ok && page.result.headers).toEqual({
      'x-robots-tag': 'noindex',
    });
    const record: FetchRecord = {
      id: 'page',
      url: 'https://healthy.example/',
      result: failFetch('timeout'),
    };
    expect(makeSnapshot({ records: { page: record } }).records).toEqual({
      page: record,
    });
  });

  it('require a value whole wherever it replaces the default', () => {
    assertType<DeepPartial<PageSnapshot>>({
      result: failFetch('timeout'),
      facts: { og: {} },
    });
    // @ts-expect-error: a failed fetch replaces the default success, so it must be complete
    assertType<DeepPartial<PageSnapshot>>({ result: { ok: false } });
    // @ts-expect-error: a key-value map is replaced whole, so it holds no undefined values
    assertType<DeepPartial<PageSnapshot>>({ facts: { og: { x: undefined } } });
    // @ts-expect-error: records are replaced whole, so each record must be complete
    assertType<DeepPartial<Snapshot>>({ records: { agentsMd: { url: '/x' } } });
  });

  it('refuse to complete a partial object that has no default', () => {
    expect(() => makePage({ extra: { a: 1 } } as never)).toThrow('"extra"');
  });
});
