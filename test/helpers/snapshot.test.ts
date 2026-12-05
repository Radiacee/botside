import { describe, expect, it } from 'vitest';
import { failFetch, makePage, makeSnapshot, okFetch } from './snapshot';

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

  it('returns fresh objects on every call', () => {
    makeSnapshot().page.facts?.h1.push('extra');
    expect(makeSnapshot().page.facts?.h1).toHaveLength(1);
  });
});
