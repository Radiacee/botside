import { describe, expect, it } from 'vitest';
import type { ProductFacts } from '@/lib/types';
import {
  type DeepPartial,
  failFetch,
  makePage,
  makeSnapshot,
} from '@/test/helpers/snapshot';
import { check } from './read-reviews-visible';

const PRODUCT_URL = 'https://healthy.example/products/speckled-mug';
const JUDGE_ME =
  '<script src="https://cdn.judge.me/widget_preloader.js" defer></script><div class="jdgm-widget jdgm-review-widget"></div>';
const YOTPO = '<div class="yotpo yotpo-main-widget"></div>';

/** A store product page whose HTML holds `widgets`, with visible `text` and `product`. */
function productInput(
  widgets: string,
  text = 'Speckled mug $18.00 Add to cart',
  product: DeepPartial<ProductFacts> | null = { name: 'Speckled mug' },
) {
  return makeSnapshot({
    input: { url: PRODUCT_URL, pathAndQuery: '/products/speckled-mug' },
    siteType: 'store',
    pageType: 'product',
    page: {
      url: PRODUCT_URL,
      html: `<!doctype html><html><head></head><body><h1>Speckled mug</h1>${widgets}</body></html>`,
      facts: { visibleText: text, wordCount: text.split(' ').length },
      product,
    },
  });
}

describe('read.reviews-visible', () => {
  it('is unknown when the input page could not be read', () => {
    const out = check.run(
      makeSnapshot({
        siteType: 'store',
        pageType: 'product',
        page: { result: failFetch('network'), html: null, facts: null },
      }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('is unknown when a content site could not be read', () => {
    const out = check.run(
      makeSnapshot({ page: { result: failFetch('dns'), facts: null } }),
    );
    expect(out.status).toBe('unknown');
  });

  it('does not apply to a site that sells nothing', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('na');
    expect(out.data).toBeUndefined();
  });

  it('is unknown when a store has no readable product page', () => {
    for (const productPage of [
      null,
      makePage({ url: PRODUCT_URL, result: failFetch('timeout') }),
    ]) {
      const out = check.run(
        makeSnapshot({ siteType: 'store', pageType: 'home', productPage }),
      );
      expect(out.status).toBe('unknown');
      expect(out.summary).toMatch(/product URL/);
    }
  });

  it('does not apply when the product page has no review widget', () => {
    const out = check.run(productInput(''));
    expect(out.status).toBe('na');
    expect(out.fixIds).toBeUndefined();
    expect(out.data).toBeUndefined();
  });

  describe('pass', () => {
    it('passes when the product has a rating in its structured data', () => {
      const out = check.run(
        productInput(JUDGE_ME, 'Speckled mug', {
          name: 'Speckled mug',
          rating: { value: 4.8, count: 23 },
        }),
      );
      expect(out.status).toBe('pass');
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toEqual({ vendors: ['Judge.me'] });
      expect(out.summary).toContain('Judge.me');
    });

    it.each([
      'Rated 4.8 out of 5',
      '4.8/5',
      '4 / 5 stars',
      '23 reviews',
      '1 review',
    ])('passes when the visible text shows %j', (text) => {
      expect(check.run(productInput(JUDGE_ME, text)).status).toBe('pass');
    });

    it('passes when the structured data lists reviews', () => {
      const out = check.run(
        productInput(YOTPO, 'Speckled mug', {
          name: 'Speckled mug',
          reviewCount: 3,
        }),
      );
      expect(out.status).toBe('pass');
    });
  });

  describe('warn', () => {
    it('warns when the widget loads in the browser and the HTML shows no rating', () => {
      const out = check.run(productInput(JUDGE_ME));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['reviews-server-rendered']);
      expect(out.summary).toContain('Judge.me');
      expect(out.summary).not.toMatch(/fault|broken|bad/i);
      expect(out.data).toEqual({ vendors: ['Judge.me'] });
    });

    it('names every vendor found', () => {
      const out = check.run(productInput(`${JUDGE_ME}${YOTPO}`));
      expect(out.status).toBe('warn');
      expect(out.data).toEqual({ vendors: ['Judge.me', 'Yotpo'] });
      expect(out.summary).toMatch(/Judge\.me and Yotpo/);
    });

    it('names a vendor that starts with a vowel without a wrong article', () => {
      const out = check.run(
        productInput('<div class="oke-reviews-widget"></div>'),
      );
      expect(out.status).toBe('warn');
      expect(out.data).toEqual({ vendors: ['Okendo'] });
      expect(out.summary).toMatch(/Okendo/);
      expect(out.summary).not.toMatch(/\ba Okendo\b/);
    });

    it('does not count a rating without a value or a count', () => {
      const out = check.run(
        productInput(JUDGE_ME, 'Speckled mug', {
          name: 'Speckled mug',
          rating: { value: null, count: null },
        }),
      );
      expect(out.status).toBe('warn');
    });
  });

  describe('sampled product page', () => {
    it('reads the widget on the sampled product page', () => {
      const s = makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        productPage: {
          url: PRODUCT_URL,
          html: `<!doctype html><html><body>${JUDGE_ME}</body></html>`,
          facts: { visibleText: 'Speckled mug', wordCount: 2 },
        },
      });
      const out = check.run(s);
      expect(out.status).toBe('warn');
      expect(out.page).toBe('sample-product');
    });

    it('ignores a widget on the input page when the product page has none', () => {
      const s = makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        page: { html: `<!doctype html><html><body>${JUDGE_ME}</body></html>` },
        productPage: { url: PRODUCT_URL },
      });
      expect(check.run(s).status).toBe('na');
    });
  });

  describe('on a product page larger than the 2 MB of HTML Botside reads', () => {
    it('is unknown when the part read shows no rating', () => {
      const s = productInput(JUDGE_ME);
      s.page.result = {
        ...s.page.result,
        truncated: true,
      } as typeof s.page.result;
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          'This product page is larger than the 2 MB of HTML Botside reads, and the part it read shows no rating for the reviews it loads through a widget from Judge.me, so it could not check whether crawlers can read one.',
        page: 'input',
        data: { vendors: ['Judge.me'] },
      });
    });

    it('passes when the part read shows a rating', () => {
      const s = productInput(JUDGE_ME, 'Speckled mug 4.8 out of 5');
      s.page.result = {
        ...s.page.result,
        truncated: true,
      } as typeof s.page.result;
      expect(check.run(s).status).toBe('pass');
    });
  });

  it('is unknown when the product page HTML is not available', () => {
    const s = productInput(JUDGE_ME);
    s.page.html = null;
    expect(check.run(s).status).toBe('unknown');
  });
});
