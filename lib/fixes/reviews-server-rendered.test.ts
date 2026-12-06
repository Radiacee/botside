import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { REVIEW_VENDORS } from '@/lib/detect/widgets';
import { parsePage } from '@/lib/parse/html';
import {
  FIXTURE_CONTEXTS,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { productDrop, renderLiquid } from '@/test/helpers/liquid-render';
import { makeSnapshot } from '@/test/helpers/snapshot';
import { fix } from './reviews-server-rendered';

const URL_ = 'https://lumen-candle.example/products/amber-glow-candle';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'lumen', 'hostile']);
});

const shopify = (ctx = makeFixContext()) => fix.generate(ctx).snippets.shopify!;
const rendered = (product: Record<string, unknown>) =>
  renderLiquid(shopify().code, { product });
const collapsed = (text: string) => text.replace(/\s+/g, ' ').trim();

describe('the Shopify snippet', () => {
  it('prints the rating and the number of reviews as text', () => {
    expect(collapsed(rendered(productDrop()))).toContain(
      'Rated 4.8 out of 5 (23 reviews)',
    );
  });

  it('says "1 review" for one', () => {
    const product = productDrop({
      metafields: {
        reviews: {
          rating: { value: { rating: 5, scale_min: 1, scale_max: 5 } },
          rating_count: { value: 1 },
        },
      },
    });
    expect(collapsed(rendered(product))).toContain(
      'Rated 5 out of 5 (1 review)',
    );
  });

  it('prints nothing without the metafields', () => {
    expect(rendered(productDrop({ metafields: {} })).trim()).toBe('');
    const onlyRating = productDrop({
      metafields: {
        reviews: { rating: { value: { rating: 4.8, scale_max: 5 } } },
      },
    });
    expect(rendered(onlyRating).trim()).toBe('');
  });

  describe('on a product page with a review widget', () => {
    const loader =
      '<script src="https://cdn.judge.me/widget_preloader.js" async></script>';
    const status = (paragraph: string) => {
      const html = `<!doctype html><html lang="en"><head><title>Amber Glow Candle</title>${loader}</head><body><main><h1>Amber Glow Candle</h1>${paragraph}<div class="jdgm-widget"></div></main></body></html>`;
      return getCheck('read.reviews-visible').run(
        makeSnapshot({
          siteType: 'store',
          pageType: 'product',
          page: { url: URL_, html, facts: parsePage(html, URL_) },
        }),
      ).status;
    };

    it('passes the check with the rendered rating', () => {
      expect(status(rendered(productDrop()))).toBe('pass');
    });

    it('warns without it', () => {
      expect(status('')).toBe('warn');
    });
  });
});

describe('caveats', () => {
  it('are fresh objects for each platform and each call', () => {
    const first = fix.generate(FIXTURE_CONTEXTS.lumen).snippets;
    const second = fix.generate(FIXTURE_CONTEXTS.lumen).snippets;
    const snippets = [...Object.values(first), ...Object.values(second)];
    expect(new Set(snippets).size).toBe(snippets.length);
    const caveats = snippets.map((one) => one.caveats);
    expect(new Set(caveats).size).toBe(caveats.length);
  });

  it('name a detected review app in a neutral sentence', () => {
    expect(shopify(FIXTURE_CONTEXTS.lumen).caveats).toContain(
      "Botside saw a review widget from Judge.me on this page. Many review apps can also print the rating on the server: check the app's settings before adding code.",
    );
  });

  it('name no vendor for a hostile context', () => {
    for (const ctx of [
      FIXTURE_CONTEXTS.hostile,
      hostileContext(FIXTURE_CONTEXTS.lumen),
    ]) {
      for (const snippet of Object.values(fix.generate(ctx).snippets)) {
        const text = snippet.caveats.join('\n');
        for (const vendor of REVIEW_VENDORS) {
          expect(text).not.toContain(vendor);
        }
      }
    }
  });

  it('say which metafields the snippet reads', () => {
    expect(shopify().caveats).toContainEqual(
      expect.stringMatching(
        /prints a rating only when the review app writes the standard reviews\.rating and reviews\.rating_count metafields/,
      ),
    );
  });
});
