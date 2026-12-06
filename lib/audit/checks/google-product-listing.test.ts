import { describe, expect, it } from 'vitest';
import { extractProduct, extractStructuredData } from '@/lib/parse/jsonld';
import type { OfferFacts, ProductFacts } from '@/lib/types';
import {
  failFetch,
  makeSnapshot,
  type DeepPartial,
} from '@/test/helpers/snapshot';
import { check } from './google-product-listing';

const PRODUCT_URL = 'https://healthy.example/products/mug';

function offer(overrides: Partial<OfferFacts> = {}): OfferFacts {
  return {
    type: 'Offer',
    price: 18.5,
    priceCurrency: 'EUR',
    availability: 'InStock',
    hasShippingDetails: false,
    hasReturnPolicy: false,
    ...overrides,
  };
}

// A product with everything Google requires for merchant listings, and nothing more.
const ELIGIBLE: DeepPartial<ProductFacts> = {
  name: 'Speckled mug',
  images: ['https://healthy.example/images/mug.jpg'],
  offers: [offer()],
};

// A store whose input page is the product page holding `product`.
function productPage(product: DeepPartial<ProductFacts> | null) {
  return makeSnapshot({
    siteType: 'store',
    pageType: 'product',
    page: { url: PRODUCT_URL, product },
  });
}

const ALL_FOUND = [
  { label: 'Name', value: 'Found', status: 'pass' },
  { label: 'Image', value: 'Found', status: 'pass' },
  { label: 'Offer', value: 'Single offer', status: 'pass' },
  { label: 'Price above zero', value: 'Found', status: 'pass' },
  { label: 'Currency', value: 'Found', status: 'pass' },
];

describe('google.product-listing', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: { result: failFetch('timeout'), product: ELIGIBLE },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'This page could not be read because it timed out, so Botside could not check its product data.',
    });
  });

  it('does not apply to a site that is not a store', () => {
    const s = makeSnapshot({
      siteType: 'site',
      pageType: 'product',
      page: { product: ELIGIBLE },
    });
    expect(check.run(s)).toEqual({
      status: 'na',
      summary:
        'This site does not appear to sell products, so there are no product data to check.',
    });
  });

  it('does not apply to a site that is not a store, even without a product page', () => {
    expect(check.run(makeSnapshot({ siteType: 'site' })).status).toBe('na');
  });

  it('is unknown on a store page without a sampled product page', () => {
    const s = makeSnapshot({ siteType: 'store', pageType: 'home' });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'Botside found no product page to sample on this store; scan a product URL to check its product data.',
    });
  });

  it('is unknown when the sampled product page could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: {
        url: PRODUCT_URL,
        result: { status: 404 },
        product: ELIGIBLE,
      },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary: `Botside could not read the sampled product page (${PRODUCT_URL}) because it answered with HTTP 404; scan a product URL to check its product data.`,
    });
  });

  it('is unknown when the product is described only in microdata', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: { structured: { microdataTypes: ['Product', 'Offer'] } },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'This page describes its product in microdata, which Botside does not read, so its product data could not be checked.',
      page: 'input',
    });
  });

  it('fails when the page has no Product structured data', () => {
    expect(check.run(productPage(null))).toEqual({
      status: 'fail',
      summary:
        'This page has no Product structured data, so its product is not eligible for Google merchant listings.',
      page: 'input',
      fixIds: ['product-jsonld'],
      data: { missingRequired: ['Product'] },
    });
  });

  it.each<[string, DeepPartial<ProductFacts>, string[]]>([
    ['no name', { ...ELIGIBLE, name: null }, ['name']],
    ['no image', { ...ELIGIBLE, images: [] }, ['image']],
    [
      'a price of zero',
      { ...ELIGIBLE, offers: [offer({ price: 0 })] },
      ['offers.price'],
    ],
    [
      'no price',
      { ...ELIGIBLE, offers: [offer({ price: null })] },
      ['offers.price'],
    ],
    [
      'no currency',
      { ...ELIGIBLE, offers: [offer({ priceCurrency: null })] },
      ['offers.priceCurrency'],
    ],
    [
      'only a price range',
      { ...ELIGIBLE, offers: [offer({ type: 'AggregateOffer' })] },
      ['single Offer'],
    ],
    [
      'only a price range without a currency',
      {
        ...ELIGIBLE,
        offers: [offer({ type: 'AggregateOffer', priceCurrency: null })],
      },
      ['offers.priceCurrency', 'single Offer'],
    ],
    [
      'no offer',
      { ...ELIGIBLE, offers: [] },
      ['offers.price', 'offers.priceCurrency'],
    ],
    ['nothing', {}, ['name', 'image', 'offers.price', 'offers.priceCurrency']],
  ])('fails with %s', (_, product, missing) => {
    const result = check.run(productPage(product));
    expect(result).toMatchObject({
      status: 'fail',
      page: 'input',
      fixIds: ['product-jsonld'],
      data: { missingRequired: missing },
    });
  });

  it('names what is missing in plain language', () => {
    const result = check.run(
      productPage({ ...ELIGIBLE, images: [], offers: [offer({ price: 0 })] }),
    );
    expect(result.summary).toBe(
      'This product is not eligible for Google merchant listings, because its structured data lacks an image and a price above zero.',
    );
    expect(result.details).toEqual([
      { label: 'Name', value: 'Found', status: 'pass' },
      { label: 'Image', value: 'Not found', status: 'fail' },
      { label: 'Offer', value: 'Single offer', status: 'pass' },
      { label: 'Price above zero', value: 'Not found', status: 'fail' },
      { label: 'Currency', value: 'Found', status: 'pass' },
    ]);
  });

  it('asks for a single offer when there is only a price range', () => {
    const result = check.run(
      productPage({ ...ELIGIBLE, offers: [offer({ type: 'AggregateOffer' })] }),
    );
    expect(result.summary).toBe(
      'This product is not eligible for Google merchant listings, because its structured data lacks a single offer instead of a price range.',
    );
    expect(result.details?.[2]).toEqual({
      label: 'Offer',
      value: 'Price range only (AggregateOffer)',
      status: 'fail',
    });
  });

  it('reports no offer at all', () => {
    const result = check.run(productPage({ ...ELIGIBLE, offers: [] }));
    expect(result.summary).toBe(
      'This product is not eligible for Google merchant listings, because its structured data lacks a price above zero and a currency.',
    );
    expect(result.details?.slice(2)).toEqual([
      { label: 'Offer', value: 'Not found', status: 'fail' },
      { label: 'Price above zero', value: 'Not found', status: 'fail' },
      { label: 'Currency', value: 'Not found', status: 'fail' },
    ]);
  });

  it('reads the single offer with the fewest gaps', () => {
    const offers = [
      offer({ type: 'AggregateOffer' }),
      offer({ price: null, priceCurrency: null }),
      offer({ priceCurrency: null }),
    ];
    expect(check.run(productPage({ ...ELIGIBLE, offers })).data).toEqual({
      missingRequired: ['offers.priceCurrency'],
    });
  });

  it('passes when one of several offers is complete', () => {
    const offers = [
      offer({ price: 0 }),
      offer(),
      offer({ type: 'AggregateOffer' }),
    ];
    expect(check.run(productPage({ ...ELIGIBLE, offers })).status).toBe('pass');
  });

  it('passes when the product has a name, an image and a complete single offer', () => {
    expect(check.run(productPage(ELIGIBLE))).toEqual({
      status: 'pass',
      summary:
        'This product is eligible for Google merchant listings: its structured data has a name, an image and a single offer with a price and currency.',
      details: ALL_FOUND,
      page: 'input',
      data: { missingRequired: [] },
    });
  });

  it('reports on the sampled product page when the input is not a product page', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: { url: PRODUCT_URL, product: ELIGIBLE },
    });
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      summary:
        'The sampled product is eligible for Google merchant listings: its structured data has a name, an image and a single offer with a price and currency.',
      page: 'sample-product',
    });
  });

  it('fails on a sampled product page without Product structured data', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: { url: PRODUCT_URL },
    });
    expect(check.run(s)).toMatchObject({
      status: 'fail',
      summary:
        'The sampled product page has no Product structured data, so its product is not eligible for Google merchant listings.',
      page: 'sample-product',
      data: { missingRequired: ['Product'] },
    });
  });

  it('reads the variants of a ProductGroup', () => {
    const structured = extractStructuredData(
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ProductGroup',
        name: 'Ethiopia Guji',
        image: 'https://healthy.example/images/guji.jpg',
        hasVariant: [
          {
            '@type': 'Product',
            sku: 'GUJI-250',
            offers: { '@type': 'Offer', price: '14.00', priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            sku: 'GUJI-1000',
            offers: { '@type': 'Offer', price: '48.00', priceCurrency: 'USD' },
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
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      data: { missingRequired: [] },
    });
  });
});
