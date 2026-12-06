import { describe, expect, it } from 'vitest';
import type { PageSnapshot } from '@/lib/types';
import { failFetch, makePage, makeSnapshot } from '@/test/helpers/snapshot';
import { pageReadable, productContext, type ReadablePage } from './context';

describe('pageReadable', () => {
  it('accepts a healthy page', () => {
    expect(pageReadable(makePage())).toBe(true);
    expect(pageReadable(makePage({ result: { status: 204 } }))).toBe(true);
  });

  it('rejects a missing page', () => {
    expect(pageReadable(null)).toBe(false);
  });

  it('rejects a failed fetch', () => {
    expect(pageReadable(makePage({ result: failFetch('timeout') }))).toBe(
      false,
    );
  });

  it('rejects a status outside 2xx', () => {
    expect(pageReadable(makePage({ result: { status: 404 } }))).toBe(false);
    expect(pageReadable(makePage({ result: { status: 301 } }))).toBe(false);
  });

  it('rejects a challenged page', () => {
    const challenged = makePage({
      challenge: {
        challenged: true,
        vendor: 'Cloudflare',
        signal: 'cf-mitigated: challenge',
      },
    });
    expect(pageReadable(challenged)).toBe(false);
  });

  it('rejects a page without facts or structured data', () => {
    expect(pageReadable(makePage({ facts: null }))).toBe(false);
    expect(pageReadable(makePage({ structured: null }))).toBe(false);
  });

  it('narrows the page, so callers need no non-null assertions', () => {
    const page: PageSnapshot | null = makePage();
    expect(pageReadable(page)).toBe(true);
    if (pageReadable(page)) {
      // These compile only because pageReadable is a type guard.
      const title: string | null = page.facts.title;
      const status: number = page.result.status;
      const blocks: number = page.structured.blocks.length;
      expect([title, status, blocks]).toEqual([
        makePage().facts?.title,
        200,
        0,
      ]);
    }
    const readable: ReadablePage[] = [page, null].filter(pageReadable);
    expect(readable).toEqual([page]);
  });
});

describe('productContext', () => {
  const sample = makePage({ url: 'https://healthy.example/products/mug' });

  it('uses the input page when it is a product page', () => {
    const s = makeSnapshot({ pageType: 'product' });
    expect(productContext(s)).toBe(s.page);
  });

  it('uses the sampled product page on a home page', () => {
    const s = makeSnapshot({ pageType: 'home', productPage: sample });
    expect(productContext(s)).toBe(s.productPage);
    expect(productContext(s)?.url).toBe(sample.url);
  });

  it('is null on a home page without a sampled product page', () => {
    expect(productContext(makeSnapshot({ pageType: 'home' }))).toBeNull();
  });
});
