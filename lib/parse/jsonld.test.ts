import { describe, expect, it } from 'vitest';
import type { ProductFacts } from '@/lib/types';
import {
  deeplyNestedPages,
  largeJsonLdPage,
  timed,
} from '@/test/helpers/hostile-html';
import { extractProduct, extractStructuredData, findNodes } from './jsonld';

const PAGE_URL = 'https://shop.example/products/speckled-mug';

function jsonLd(...blocks: unknown[]): string {
  return blocks
    .map(
      (block) =>
        `<script type="application/ld+json">${typeof block === 'string' ? block : JSON.stringify(block)}</script>`,
    )
    .join('\n');
}

function page(head: string, body = ''): string {
  return `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
}

function productFrom(...blocks: unknown[]): ProductFacts | null {
  return extractProduct(
    extractStructuredData(page(jsonLd(...blocks))),
    PAGE_URL,
  );
}

// The message JSON.parse gives for `text`.
function parserMessage(text: string): string {
  try {
    JSON.parse(text);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${text} is valid JSON`);
}

const NO_OFFER_EXTRAS = { hasShippingDetails: false, hasReturnPolicy: false };

describe('extractStructuredData', () => {
  it('reports an invalid block and still reads the valid one', () => {
    const organization = {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Brightside Ceramics',
      url: 'https://shop.example/',
    };
    const broken = '{"@type": "Product", "name": "Speckled Mug",}';
    const sd = extractStructuredData(page(jsonLd(organization, broken)));
    expect(sd.blocks).toEqual([
      { index: 0, ok: true, error: null, types: ['Organization'] },
      { index: 1, ok: false, error: parserMessage(broken), types: [] },
    ]);
    expect(sd.nodes).toEqual([{ types: ['Organization'], data: organization }]);
  });

  it('flattens @graph, top-level arrays and nested mainEntity', () => {
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Brightside' },
        {
          '@type': ['ItemPage', 'WebPage'],
          mainEntity: { '@type': 'https://schema.org/Product', name: 'Mug' },
        },
      ],
    };
    const list = [
      { '@type': 'http://schema.org/BreadcrumbList' },
      { '@type': 'schema:Organization', name: 'Brightside' },
    ];
    const sd = extractStructuredData(page(jsonLd(graph, list)));
    expect(sd.nodes.map((node) => node.types)).toEqual([
      ['WebSite'],
      ['ItemPage', 'WebPage'],
      ['Product'],
      ['BreadcrumbList'],
      ['Organization'],
    ]);
    expect(sd.nodes[2].data).toEqual({
      '@type': 'https://schema.org/Product',
      name: 'Mug',
    });
    expect(sd.blocks.map((block) => block.types)).toEqual([
      ['WebSite', 'ItemPage', 'WebPage', 'Product'],
      ['BreadcrumbList', 'Organization'],
    ]);
  });

  it('keeps objects without a type out of the nodes', () => {
    const sd = extractStructuredData(
      page(
        jsonLd(
          { '@context': 'https://schema.org', name: 'Untyped' },
          { '@type': [42, null, 'Product', ' https://schema.org/Product '] },
        ),
      ),
    );
    expect(sd.nodes.map((node) => node.types)).toEqual([['Product']]);
    expect(sd.blocks.map((block) => block.types)).toEqual([[], ['Product']]);
  });

  it('reads JSON-LD scripts in the body and only those', () => {
    const html = page(
      '<script type="application/json">{"@type": "Product"}</script>' +
        '<script>window.x = {"@type": "Product"};</script>',
      '<script type="Application/LD+JSON; charset=utf-8">{"@type": "Organization"}</script>' +
        `<template>${jsonLd({ '@type': 'Event' })}</template>`,
    );
    expect(extractStructuredData(html).blocks).toEqual([
      { index: 0, ok: true, error: null, types: ['Organization'] },
    ]);
  });

  it('reads the valid block after one broken by a raw </script>', () => {
    const hostile = '</script><script>alert(1)</script>{{ 7*7 }}';
    const broken = `{"@type": "Product", "name": "${hostile}"}`;
    const escaped = JSON.stringify({ '@type': 'Product', name: hostile })
      .split('<')
      .join('\\u003c');
    const sd = extractStructuredData(page(jsonLd(broken, escaped)));
    expect(sd.blocks).toEqual([
      {
        index: 0,
        ok: false,
        error: parserMessage('{"@type": "Product", "name": "'),
        types: [],
      },
      { index: 1, ok: true, error: null, types: ['Product'] },
    ]);
    expect(sd.nodes.map((node) => node.data.name)).toEqual([hostile]);
  });

  it('lists microdata item types', () => {
    const sd = extractStructuredData(
      page(
        '',
        '<div itemscope itemtype="https://schema.org/Product">' +
          '<span itemprop="offers" itemscope itemtype="http://schema.org/Offer"></span></div>' +
          '<div itemscope itemtype="https://schema.org/Product https://schema.org/IndividualProduct"></div>',
      ),
    );
    expect(sd.microdataTypes).toEqual([
      'Product',
      'Offer',
      'IndividualProduct',
    ]);
  });

  it('finds nothing on a page without structured data', () => {
    const sd = extractStructuredData(page('<title>Plain</title>', '<p>Hi</p>'));
    expect(sd).toEqual({ blocks: [], nodes: [], microdataTypes: [] });
    expect(extractProduct(sd, PAGE_URL)).toBeNull();
  });

  it('never throws on odd or deeply nested JSON', () => {
    const deep = '['.repeat(100_000) + ']'.repeat(100_000);
    const html = page(
      jsonLd(
        { '@type': 42, mainEntity: null, '@graph': 'not a graph' },
        deep,
        '"just a string"',
        'null',
        '',
      ),
    );
    const sd = extractStructuredData(html);
    expect(sd.nodes).toEqual([]);
    expect(sd.blocks.map((block) => block.ok)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('findNodes', () => {
  it('returns the nodes of a type, whatever IRI names it', () => {
    const sd = extractStructuredData(
      page(
        jsonLd([
          { '@type': 'Organization', name: 'A' },
          { '@type': ['Store', 'Organization'], name: 'B' },
          { '@type': 'WebSite', name: 'C' },
        ]),
      ),
    );
    const names = (type: string) =>
      findNodes(sd, type).map((node) => node.data.name);
    expect(names('Organization')).toEqual(['A', 'B']);
    expect(names('https://schema.org/Store')).toEqual(['B']);
    expect(names('Product')).toEqual([]);
  });
});

describe('extractProduct', () => {
  it('reads a complete Product', () => {
    expect(
      productFrom({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Speckled Mug',
        image: 'https://shop.example/mug.jpg',
        description: 'A stoneware mug\n  with a speckled glaze.',
        brand: { '@type': 'Brand', name: 'Brightside Ceramics' },
        sku: 'MUG-01',
        gtin13: '4006381333931',
        mpn: 'BC-MUG-01',
        offers: {
          '@type': 'Offer',
          price: '18.00',
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingRate: {
              '@type': 'MonetaryAmount',
              value: '4.95',
              currency: 'EUR',
            },
          },
          hasMerchantReturnPolicy: {
            '@type': 'MerchantReturnPolicy',
            merchantReturnDays: 30,
          },
        },
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: '4.8',
          reviewCount: '23',
        },
        review: [
          { '@type': 'Review', reviewBody: 'Lovely.' },
          { '@type': 'Review', reviewBody: 'Sturdy.' },
        ],
      }),
    ).toEqual({
      nodeType: 'Product',
      name: 'Speckled Mug',
      images: ['https://shop.example/mug.jpg'],
      description: 'A stoneware mug with a speckled glaze.',
      brand: 'Brightside Ceramics',
      sku: 'MUG-01',
      gtin: '4006381333931',
      mpn: 'BC-MUG-01',
      offers: [
        {
          type: 'Offer',
          price: 18,
          priceCurrency: 'EUR',
          availability: 'InStock',
          hasShippingDetails: true,
          hasReturnPolicy: true,
        },
      ],
      rating: { value: 4.8, count: 23 },
      reviewCount: 2,
    });
  });

  it('reads offers given as an array', () => {
    const product = productFrom({
      '@type': 'Product',
      offers: [
        { '@type': 'Offer', price: '18.00', priceCurrency: 'EUR' },
        { '@type': 'Offer', price: 20, priceCurrency: 'USD' },
      ],
    });
    expect(product?.offers).toEqual([
      {
        type: 'Offer',
        price: 18,
        priceCurrency: 'EUR',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
      {
        type: 'Offer',
        price: 20,
        priceCurrency: 'USD',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
    ]);
  });

  it('reads the price and currency from priceSpecification when the offer has none of its own', () => {
    // WooCommerce with Yoast gives the price only inside a list of UnitPriceSpecification.
    const product = productFrom({
      '@type': 'Product',
      offers: [
        {
          '@type': 'Offer',
          priceSpecification: [
            {
              '@type': 'UnitPriceSpecification',
              price: '0.00',
              priceCurrency: 'USD',
              valueAddedTaxIncluded: false,
            },
          ],
          availability: 'https://schema.org/InStock',
        },
        {
          '@type': 'Offer',
          priceSpecification: {
            '@type': 'PriceSpecification',
            price: 24.5,
            priceCurrency: 'EUR',
          },
        },
        {
          '@type': 'Offer',
          price: '18.00',
          priceSpecification: { price: '99.00', priceCurrency: 'GBP' },
        },
      ],
    });
    expect(product?.offers).toEqual([
      {
        type: 'Offer',
        price: 0,
        priceCurrency: 'USD',
        availability: 'InStock',
        ...NO_OFFER_EXTRAS,
      },
      {
        type: 'Offer',
        price: 24.5,
        priceCurrency: 'EUR',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
      // The offer's own price stands; only what it lacks comes from priceSpecification.
      {
        type: 'Offer',
        price: 18,
        priceCurrency: 'GBP',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
    ]);
  });

  it('lists the offers inside an AggregateOffer after it', () => {
    const product = productFrom({
      '@type': 'Product',
      offers: {
        '@type': 'AggregateOffer',
        lowPrice: '16.00',
        highPrice: '20.00',
        priceCurrency: 'EUR',
        offers: [
          { '@type': 'Offer', price: '16.00', priceCurrency: 'EUR' },
          {
            price: '20.00',
            priceCurrency: 'EUR',
            shippingDetails: { '@type': 'OfferShippingDetails' },
          },
        ],
      },
    });
    expect(product?.offers).toEqual([
      {
        type: 'AggregateOffer',
        price: 16,
        priceCurrency: 'EUR',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
      {
        type: 'Offer',
        price: 16,
        priceCurrency: 'EUR',
        availability: null,
        ...NO_OFFER_EXTRAS,
      },
      {
        type: 'Offer',
        price: 20,
        priceCurrency: 'EUR',
        availability: null,
        hasShippingDetails: true,
        hasReturnPolicy: false,
      },
    ]);
  });

  it.each<[unknown, number | null]>([
    ['18.00', 18],
    ['18', 18],
    [18.5, 18.5],
    ['18,50', 18.5],
    ['18,5', 18.5],
    [' 7.5 ', 7.5],
    ['$18.00', null],
    ['18.00 EUR', null],
    ['1,299.00', null],
    // A comma before exactly three digits may separate thousands.
    ['1,299', null],
    ['', null],
    [null, null],
    ['free', null],
  ])('reads the price %j as %j', (price, expected) => {
    const product = productFrom({
      '@type': 'Product',
      offers: { '@type': 'Offer', price },
    });
    expect(product?.offers[0].price).toBe(expected);
  });

  it.each<[unknown, string | null]>([
    ['Brightside', 'Brightside'],
    [{ '@type': 'Brand', name: 'Brightside' }, 'Brightside'],
    [{ '@type': 'Organization', name: ' Brightside ' }, 'Brightside'],
    [[{ '@type': 'Brand', name: 'Brightside' }], 'Brightside'],
    [{ '@type': 'Brand' }, null],
  ])('reads the brand %j', (brand, expected) => {
    expect(productFrom({ '@type': 'Product', brand })?.brand).toBe(expected);
  });

  it.each(['gtin8', 'gtin12', 'gtin13', 'gtin14', 'gtin'])(
    'reads %s as the GTIN',
    (key) => {
      const product = productFrom({
        '@type': 'Product',
        [key]: '0012345678905',
      });
      expect(product?.gtin).toBe('0012345678905');
    },
  );

  it('reads identifiers given as numbers', () => {
    const product = productFrom({
      '@type': 'Product',
      gtin13: 4006381333931,
      sku: 1042,
    });
    expect(product?.gtin).toBe('4006381333931');
    expect(product?.sku).toBe('1042');
  });

  it.each<[unknown, string[]]>([
    ['https://shop.example/a.jpg', ['https://shop.example/a.jpg']],
    [
      [
        'https://shop.example/a.jpg',
        'https://shop.example/b.jpg',
        'https://shop.example/a.jpg',
      ],
      ['https://shop.example/a.jpg', 'https://shop.example/b.jpg'],
    ],
    [
      { '@type': 'ImageObject', url: 'https://shop.example/a.jpg' },
      ['https://shop.example/a.jpg'],
    ],
    [
      { '@type': 'ImageObject', contentUrl: 'https://shop.example/c.jpg' },
      ['https://shop.example/c.jpg'],
    ],
    [
      [
        { '@type': 'ImageObject', url: 'https://shop.example/a.jpg' },
        'https://shop.example/b.jpg',
      ],
      ['https://shop.example/a.jpg', 'https://shop.example/b.jpg'],
    ],
    [undefined, []],
  ])('reads the image %j', (image, expected) => {
    expect(productFrom({ '@type': 'Product', image })?.images).toEqual(
      expected,
    );
  });

  it('reads the rating count from ratingCount and counts single reviews', () => {
    const product = productFrom({
      '@type': 'Product',
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: 4,
        ratingCount: 10,
      },
      review: { '@type': 'Review', reviewBody: 'Good.' },
    });
    expect(product?.rating).toEqual({ value: 4, count: 10 });
    expect(product?.reviewCount).toBe(1);

    const bare = productFrom({ '@type': 'Product', name: 'Mug' });
    expect(bare?.rating).toBeNull();
    expect(bare?.reviewCount).toBe(0);
  });

  it('collects offers and identifiers from the variants of a ProductGroup', () => {
    const variant = (size: string, price: string, availability: string) => ({
      '@type': 'Product',
      name: `Speckled Mug - ${size}`,
      sku: `MUG-${size}`,
      image: `https://shop.example/${size}.jpg`,
      offers: {
        '@type': 'Offer',
        price,
        priceCurrency: 'EUR',
        availability: `https://schema.org/${availability}`,
      },
    });
    expect(
      productFrom({
        '@type': 'ProductGroup',
        name: 'Speckled Mug',
        description: 'A mug.',
        brand: { '@type': 'Brand', name: 'Brightside' },
        productGroupID: 'MUG',
        hasVariant: [
          { ...variant('S', '16.00', 'InStock'), gtin13: '4006381333931' },
          variant('L', '20.00', 'OutOfStock'),
        ],
      }),
    ).toEqual({
      nodeType: 'ProductGroup',
      name: 'Speckled Mug',
      images: ['https://shop.example/S.jpg', 'https://shop.example/L.jpg'],
      description: 'A mug.',
      brand: 'Brightside',
      sku: 'MUG-S',
      gtin: '4006381333931',
      mpn: null,
      offers: [
        {
          type: 'Offer',
          price: 16,
          priceCurrency: 'EUR',
          availability: 'InStock',
          ...NO_OFFER_EXTRAS,
        },
        {
          type: 'Offer',
          price: 20,
          priceCurrency: 'EUR',
          availability: 'OutOfStock',
          ...NO_OFFER_EXTRAS,
        },
      ],
      rating: null,
      reviewCount: 0,
    });
  });

  describe('with several Product nodes', () => {
    const related = (n: number) => ({
      '@type': 'Product',
      name: `Related ${n}`,
      url: `https://shop.example/products/related-${n}`,
    });

    it('returns the one whose url is the page, ignoring query and fragment', () => {
      const main = {
        '@type': 'Product',
        name: 'Speckled Mug',
        url: 'https://shop.example/products/speckled-mug?variant=1#reviews',
      };
      const sd = extractStructuredData(
        page(jsonLd(related(1), main, related(2))),
      );
      expect(extractProduct(sd, `${PAGE_URL}?utm_source=news`)?.name).toBe(
        'Speckled Mug',
      );
    });

    it('returns the one whose @id is the page', () => {
      const main = {
        '@type': 'Product',
        '@id': '/products/speckled-mug#product',
        name: 'Speckled Mug',
      };
      expect(productFrom(related(1), related(2), main)?.name).toBe(
        'Speckled Mug',
      );
    });

    it('returns the first when none is the page', () => {
      expect(productFrom(related(1), related(2), related(3))?.name).toBe(
        'Related 1',
      );
    });
  });

  it('returns null without a Product node', () => {
    expect(
      productFrom({ '@type': 'Organization', name: 'Brightside' }),
    ).toBeNull();
  });

  it('reads what it can from odd property values', () => {
    const product = productFrom({
      '@type': 'Product',
      name: { '@value': 'Valued name' },
      offers: 'https://shop.example/offer',
      image: [[['https://shop.example/nested.jpg']]],
      brand: [null, { name: 42 }],
      aggregateRating: [],
      review: 'Great.',
      sku: { id: 1 },
    });
    expect(product).toMatchObject({
      name: 'Valued name',
      offers: [],
      images: [],
      brand: '42',
      rating: null,
      reviewCount: 0,
      sku: null,
    });
  });
});

describe('on hostile input', () => {
  it.each(deeplyNestedPages())(
    'reads 2 MB of $name in under 2 s',
    ({ html }) => {
      const { result, ms } = timed(() => extractStructuredData(html));
      expect(ms).toBeLessThan(2_000);
      expect(result).toEqual({ blocks: [], nodes: [], microdataTypes: [] });
    },
  );

  it('reads a 1 MB JSON-LD block in under 2 s', () => {
    const { html, url, products } = largeJsonLdPage();
    const { result, ms } = timed(() => {
      const sd = extractStructuredData(html);
      return { sd, product: extractProduct(sd, url) };
    });
    expect(ms).toBeLessThan(2_000);
    expect(result.sd.blocks).toEqual([
      { index: 0, ok: true, error: null, types: ['Product'] },
    ]);
    expect(result.sd.nodes).toHaveLength(products);
    expect(result.product?.name).toBe(`Product ${products - 1}`);
  });
});
