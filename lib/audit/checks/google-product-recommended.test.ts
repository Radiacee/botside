import { describe, expect, it } from 'vitest';
import { extractProduct, extractStructuredData } from '@/lib/parse/jsonld';
import type { OfferFacts, ProductFacts } from '@/lib/types';
import {
  failFetch,
  makeSnapshot,
  type DeepPartial,
} from '@/test/helpers/snapshot';
import { check } from './google-product-recommended';

const PRODUCT_URL = 'https://healthy.example/products/mug';

function offer(overrides: Partial<OfferFacts> = {}): OfferFacts {
  return {
    type: 'Offer',
    price: 18.5,
    priceCurrency: 'EUR',
    availability: 'InStock',
    hasShippingDetails: true,
    hasReturnPolicy: true,
    ...overrides,
  };
}

// A product with all seven recommended properties the check reads.
const COMPLETE: DeepPartial<ProductFacts> = {
  name: 'Speckled mug',
  images: ['https://healthy.example/images/mug.jpg'],
  description: 'A hand-thrown stoneware mug with a speckled glaze.',
  brand: 'Brightside Ceramics',
  gtin: '0123456789012',
  offers: [offer()],
  rating: { value: 4.8, count: 23 },
};

// A store whose input page is the product page holding `product`.
function productPage(product: DeepPartial<ProductFacts> | null) {
  return makeSnapshot({
    siteType: 'store',
    pageType: 'product',
    page: { url: PRODUCT_URL, product },
  });
}

describe('google.product-recommended', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: { result: failFetch('network'), product: COMPLETE },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'This page could not be read because the connection to it failed, so Botside could not check its product data.',
    });
  });

  it('does not apply to a site that is not a store', () => {
    const s = makeSnapshot({ siteType: 'site', page: { product: COMPLETE } });
    expect(check.run(s).status).toBe('na');
  });

  it('is unknown on a store page without a readable product page', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'other',
      productPage: { url: PRODUCT_URL, facts: null, product: COMPLETE },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary: `Botside could not read the sampled product page (${PRODUCT_URL}) because it is not an HTML page; scan a product URL to check its product data.`,
    });
  });

  it('is unknown when the product is described only in microdata', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: {
        url: PRODUCT_URL,
        structured: { microdataTypes: ['Product'] },
      },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'The sampled product page describes its product in microdata, which Botside does not read, so its product data could not be checked.',
      page: 'sample-product',
    });
  });

  it('does not apply when the page has no Product structured data', () => {
    expect(check.run(productPage(null))).toEqual({
      status: 'na',
      summary:
        'This page has no Product structured data, so there are no recommended properties to check.',
      page: 'input',
    });
  });

  it.each<[string, DeepPartial<ProductFacts>]>([
    ['availability', { ...COMPLETE, offers: [offer({ availability: null })] }],
    ['brand', { ...COMPLETE, brand: null }],
    ['identifier', { ...COMPLETE, gtin: null }],
    ['description', { ...COMPLETE, description: null }],
    ['rating', { ...COMPLETE, rating: null }],
    [
      'shippingDetails',
      { ...COMPLETE, offers: [offer({ hasShippingDetails: false })] },
    ],
    [
      'hasMerchantReturnPolicy',
      { ...COMPLETE, offers: [offer({ hasReturnPolicy: false })] },
    ],
  ])('warns when %s is missing', (name, product) => {
    expect(check.run(productPage(product))).toMatchObject({
      status: 'warn',
      page: 'input',
      fixIds: ['product-jsonld'],
      data: { missingRecommended: [name] },
    });
  });

  it('names what is missing in plain language', () => {
    const result = check.run(
      productPage({
        ...COMPLETE,
        rating: null,
        offers: [offer({ hasShippingDetails: false, hasReturnPolicy: false })],
      }),
    );
    expect(result).toEqual({
      status: 'warn',
      summary:
        "This product's structured data lacks 3 properties Google recommends for merchant listings: ratings or reviews, shipping details and a return policy.",
      details: [
        { label: 'Availability', value: 'Found', status: 'pass' },
        { label: 'Brand', value: 'Found', status: 'pass' },
        { label: 'GTIN, MPN or SKU', value: 'Found', status: 'pass' },
        { label: 'Description', value: 'Found', status: 'pass' },
        { label: 'Ratings or reviews', value: 'Not found', status: 'warn' },
        { label: 'Shipping details', value: 'Not found', status: 'warn' },
        { label: 'Return policy', value: 'Not found', status: 'warn' },
      ],
      page: 'input',
      fixIds: ['product-jsonld'],
      data: {
        missingRecommended: [
          'rating',
          'shippingDetails',
          'hasMerchantReturnPolicy',
        ],
      },
    });
  });

  it('says "one property" when one is missing', () => {
    expect(check.run(productPage({ ...COMPLETE, brand: null })).summary).toBe(
      "This product's structured data lacks one property Google recommends for merchant listings: a brand.",
    );
  });

  it('lists every recommended property when the product has none', () => {
    const result = check.run(productPage({ name: 'Mug' }));
    expect(result.data).toEqual({
      missingRecommended: [
        'availability',
        'brand',
        'identifier',
        'description',
        'rating',
        'shippingDetails',
        'hasMerchantReturnPolicy',
      ],
    });
    expect(result.summary).toBe(
      "This product's structured data lacks 7 properties Google recommends for merchant listings: availability, a brand, a product identifier (GTIN, MPN or SKU), a description, ratings or reviews, shipping details and a return policy.",
    );
  });

  it.each<[string, DeepPartial<ProductFacts>]>([
    ['an MPN', { ...COMPLETE, gtin: null, mpn: 'SM-12' }],
    ['a SKU', { ...COMPLETE, gtin: null, sku: 'MUG-SPECKLED' }],
    ['reviews without a rating', { ...COMPLETE, rating: null, reviewCount: 2 }],
    [
      'the details on another offer',
      {
        ...COMPLETE,
        offers: [
          offer({ availability: null, hasShippingDetails: false }),
          offer({ hasReturnPolicy: false }),
        ],
      },
    ],
  ])('passes with %s', (_, product) => {
    expect(check.run(productPage(product)).status).toBe('pass');
  });

  it('passes when all the recommended properties it checks are present', () => {
    const result = check.run(productPage(COMPLETE));
    expect(result).toMatchObject({
      status: 'pass',
      summary:
        "This product's structured data has all 7 recommended properties that Botside checks for Google merchant listings.",
      page: 'input',
      data: { missingRecommended: [] },
    });
    expect(result.fixIds).toBeUndefined();
    expect(result.details?.every((d) => d.status === 'pass')).toBe(true);
  });

  it('reports on the sampled product page when the input is not a product page', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: {
        url: PRODUCT_URL,
        product: { ...COMPLETE, brand: null },
      },
    });
    expect(check.run(s)).toMatchObject({
      status: 'warn',
      summary:
        "The sampled product's structured data lacks one property Google recommends for merchant listings: a brand.",
      page: 'sample-product',
      data: { missingRecommended: ['brand'] },
    });
  });

  it('warns for a Shopify-style ProductGroup without rating, shipping or returns', () => {
    const structured = extractStructuredData(
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ProductGroup',
        name: 'Ethiopia Guji',
        description: 'A washed coffee with notes of peach and jasmine.',
        brand: { '@type': 'Brand', name: 'Tidewater' },
        image: 'https://healthy.example/images/guji.jpg',
        hasVariant: [
          {
            '@type': 'Product',
            sku: 'GUJI-250',
            offers: {
              '@type': 'Offer',
              price: '14.00',
              priceCurrency: 'USD',
              availability: 'https://schema.org/InStock',
            },
          },
        ],
      })}</script>`,
    );
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: {
        url: PRODUCT_URL,
        structured,
        product: extractProduct(structured, PRODUCT_URL),
      },
    });
    expect(check.run(s).data).toEqual({
      missingRecommended: [
        'rating',
        'shippingDetails',
        'hasMerchantReturnPolicy',
      ],
    });
  });
});
