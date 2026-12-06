import { Engine } from 'php-parser';
import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { PLACEHOLDER } from '@/lib/fixes/escape';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { extractProduct, extractStructuredData } from '@/lib/parse/jsonld';
import type { FixContext, Snippet, Status } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  HOSTILE,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  CONTRACT_CONTEXTS,
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { productDrop, renderLiquid } from '@/test/helpers/liquid-render';
import { makeSnapshot } from '@/test/helpers/snapshot';
import {
  assertHtml,
  assertNextTypes,
  assertPhp,
  evaluateTs,
  runPhp,
} from '@/test/helpers/snippet-parsers';
import { fix } from './product-jsonld';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, [
    'default',
    'tidewater',
    'fernhill',
    'hostile',
  ]);
});

// The parts of the JSON-LD these tests read.
interface OfferJson {
  url: string;
  hasMerchantReturnPolicy?: { merchantReturnDays: unknown };
  shippingDetails?: { shippingRate: { currency: unknown } };
}
interface ProductJson {
  '@type': string;
  name: string;
  offers?: OfferJson;
  hasVariant?: ProductJson[];
}

const OPEN = '<script type="application/ld+json">';
const CLOSE = '</script>';
const NO_PHP = runPhp('<?php\n', '1') === null;

/** The fix's snippet for `platform` in `ctx`. */
function snippet(
  platform: Platform,
  ctx: FixContext = makeFixContext(),
): Snippet {
  const found = fix.generate(ctx).snippets[platform];
  if (found === undefined) throw new Error(`No ${platform} snippet`);
  return found;
}

/** The body of the one JSON-LD script element that `html` is; it holds no `<`. */
function scriptBody(html: string): string {
  const trimmed = html.trim();
  expect(trimmed.startsWith(OPEN) && trimmed.endsWith(CLOSE), trimmed).toBe(
    true,
  );
  const body = trimmed.slice(OPEN.length, -CLOSE.length);
  expect(body).not.toContain('<');
  return body;
}

/** The statuses of the two checks that offer the fix, for a product page that holds `html`. */
function productCheckStatuses(html: string): Status[] {
  const page = `<html><head></head><body><h1>x</h1>${html}</body></html>`;
  const structured = extractStructuredData(page);
  const product = extractProduct(structured, 'https://healthy.example/');
  const s = makeSnapshot({
    siteType: 'store',
    pageType: 'product',
    page: { html: page, structured, product },
  });
  return [
    getCheck('google.product-listing').run(s).status,
    getCheck('google.product-recommended').run(s).status,
  ];
}

/** Every leaf of a JSON value with the key it sits under; an array's items sit under its key. */
function leaves(value: unknown, key = ''): [string, unknown][] {
  if (Array.isArray(value)) return value.flatMap((item) => leaves(item, key));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([name, item]) => leaves(item, name));
  }
  return [[key, value]];
}

describe('the Shopify snippet', () => {
  const { code } = snippet('shopify');
  const STORE = {
    shop: { url: 'https://store.example' },
    cart: { currency: { iso_code: 'USD' } },
  };
  const RETURNS = { return_country: 'US', return_days: '30' };
  const SHIPPING = { shipping_country: 'US', shipping_cost: '4.95' };
  const TERMS: Record<string, Record<string, string>> = {
    none: {},
    returns: RETURNS,
    shipping: SHIPPING,
    both: { ...RETURNS, ...SHIPPING },
  };
  const VARIANT_ID = 42_101_234_567_001;

  interface Branch {
    count: number;
    sku: boolean;
    barcode: boolean;
    vendor: boolean;
    image: boolean;
    reviews: boolean;
  }

  // A product drop with `count` variants (a single one is the default variant), and the
  // fields that `branch` turns off left blank, null or absent, as Shopify gives them.
  function product(branch: Partial<Branch> = {}): Record<string, unknown> {
    const { count = 2, sku = true, barcode = true } = branch;
    const { vendor = true, image = true, reviews = true } = branch;
    const defaults = productDrop();
    return productDrop({
      has_only_default_variant: count === 1,
      variants: Array.from({ length: count }, (_, index) => ({
        id: VARIANT_ID + index,
        title: count === 1 ? 'Default Title' : `${8 * (index + 1)} oz`,
        sku: sku ? `AGC-${index + 1}` : '',
        barcode: barcode ? `086000000001${index}` : null,
        price: 2800 + 1400 * index,
        available: index !== 1,
      })),
      vendor: vendor ? defaults.vendor : '',
      featured_image: image ? defaults.featured_image : null,
      metafields: reviews ? defaults.metafields : {},
    });
  }

  // The snippet with its terms filled in, as a merchant edits the lines at its top.
  function withTerms(terms: Record<string, string>): string {
    return Object.entries(terms).reduce((edited, [name, value]) => {
      const line = `assign ${name} = ''`;
      if (!edited.includes(line)) throw new Error(`No line "${line}"`);
      return edited.replace(line, `assign ${name} = '${value}'`);
    }, code);
  }

  function render(source: string, drop: Record<string, unknown>): ProductJson {
    const html = renderLiquid(source, { product: drop, ...STORE });
    return JSON.parse(scriptBody(html)) as ProductJson;
  }

  // The products that carry identifiers and offers: the product, or each variant of a group.
  function sellable(json: ProductJson): ProductJson[] {
    return json['@type'] === 'Product' ? [json] : (json.hasVariant ?? []);
  }

  function offers(json: ProductJson): OfferJson[] {
    return sellable(json).flatMap((item) => (item.offers ? [item.offers] : []));
  }

  it('writes one script element of valid JSON with no "<" in every branch', () => {
    const booleans = [true, false];
    const branches: [Branch, string][] = [1, 2, 3].flatMap((count) =>
      booleans.flatMap((sku) =>
        booleans.flatMap((barcode) =>
          booleans.flatMap((vendor) =>
            booleans.flatMap((image) =>
              booleans.flatMap((reviews) =>
                Object.keys(TERMS).map((terms): [Branch, string] => [
                  { count, sku, barcode, vendor, image, reviews },
                  terms,
                ]),
              ),
            ),
          ),
        ),
      ),
    );
    expect(branches).toHaveLength(384);
    for (const [branch, terms] of branches) {
      const json = render(withTerms(TERMS[terms]), product(branch));
      const items = sellable(json);
      expect(
        {
          type: json['@type'],
          items: items.length,
          sku: items.map((item) => 'sku' in item),
          gtin: items.map((item) => 'gtin' in item),
          image: 'image' in json,
          brand: 'brand' in json,
          rating: 'aggregateRating' in json,
          returns: offers(json).map(
            (offer) => 'hasMerchantReturnPolicy' in offer,
          ),
          shipping: offers(json).map((offer) => 'shippingDetails' in offer),
        },
        JSON.stringify({ ...branch, terms }),
      ).toEqual({
        type: branch.count === 1 ? 'Product' : 'ProductGroup',
        items: branch.count,
        sku: Array(branch.count).fill(branch.sku),
        gtin: Array(branch.count).fill(branch.barcode),
        image: branch.image,
        brand: branch.vendor,
        rating: branch.reviews,
        returns: Array(branch.count).fill('return_country' in TERMS[terms]),
        shipping: Array(branch.count).fill('shipping_country' in TERMS[terms]),
      });
    }
  });

  it('keeps a hostile product title inside a JSON string', () => {
    expect(render(code, productDrop({ title: HOSTILE })).name).toBe(HOSTILE);
  });

  it('describes one variant as a Product and more as a ProductGroup', () => {
    expect(render(code, product({ count: 1 }))).toMatchObject({
      '@type': 'Product',
      sku: 'AGC-1',
      gtin: '0860000000010',
      offers: {
        '@type': 'Offer',
        url: `https://store.example/products/amber-glow-candle?variant=${VARIANT_ID}`,
        price: 28,
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
      },
    });
    const group = render(code, product({ count: 2 }));
    expect(group).toMatchObject({
      '@type': 'ProductGroup',
      productGroupID: 7_301_234_567_890,
    });
    expect(group).not.toHaveProperty('offers');
    expect(group.hasVariant?.map((variant) => variant.offers?.url)).toEqual([
      `https://store.example/products/amber-glow-candle?variant=${VARIANT_ID}`,
      `https://store.example/products/amber-glow-candle?variant=${VARIANT_ID + 1}`,
    ]);
  });

  it('prints the terms only once all four values are filled in (Review Focus 4)', () => {
    const unedited = scriptBody(
      renderLiquid(code, { product: product(), ...STORE }),
    );
    expect(unedited).not.toContain('hasMerchantReturnPolicy');
    expect(unedited).not.toContain('shippingDetails');

    const filled = offers(render(withTerms(TERMS.both), product({ count: 3 })));
    expect(filled).toHaveLength(3);
    for (const offer of filled) {
      expect(offer.hasMerchantReturnPolicy?.merchantReturnDays).toBe(30);
      expect(offer.shippingDetails?.shippingRate.currency).toBe('USD');
    }

    expect(render(code, product({ reviews: false }))).not.toHaveProperty(
      'aggregateRating',
    );
  });

  it.each([
    ['one variant', 1],
    ['three variants', 3],
  ])('passes both product checks with %s and every value set', (_, count) => {
    const html = renderLiquid(withTerms(TERMS.both), {
      product: product({ count }),
      ...STORE,
    });
    expect(productCheckStatuses(html)).toEqual(['pass', 'pass']);
  });
});

describe.each(['html', 'webflow'] as const)('the %s snippet', (platform) => {
  const { code } = snippet(platform);
  // What a merchant fills in for each placeholder.
  const SAMPLES: Record<string, unknown> = {
    REPLACE_WITH_PRODUCT_NAME: 'Speckled Mug',
    REPLACE_WITH_PRODUCT_PAGE_URL: 'https://shop.example/products/speckled-mug',
    REPLACE_WITH_IMAGE_URL: 'https://shop.example/images/speckled-mug.jpg',
    REPLACE_WITH_DESCRIPTION: 'A 12 oz stoneware mug with a speckled glaze.',
    REPLACE_WITH_SKU: 'SM-12',
    REPLACE_WITH_BARCODE_NUMBER: '2048112000127',
    REPLACE_WITH_BRAND_NAME: 'Brightside Ceramics',
    REPLACE_WITH_AVERAGE_RATING: 4.8,
    REPLACE_WITH_HIGHEST_POSSIBLE_RATING: 5,
    REPLACE_WITH_NUMBER_OF_RATINGS: 86,
    REPLACE_WITH_PRICE_AS_A_NUMBER: '18.00',
    REPLACE_WITH_CURRENCY_CODE: 'USD',
    REPLACE_WITH_AVAILABILITY_URL: 'https://schema.org/InStock',
    REPLACE_WITH_SHIPPING_COST: '6.00',
    REPLACE_WITH_COUNTRY_CODE: 'US',
    REPLACE_WITH_NUMBER_OF_DAYS: 30,
  };

  it('leaves every value only the merchant knows to a placeholder (Review Focus 4)', () => {
    const [jsonLd] = assertHtml(code).jsonLd;
    const values = leaves(jsonLd).filter(
      ([key]) => key !== '@type' && key !== '@context',
    );
    const filled = values.filter(
      ([, value]) => typeof value !== 'string' || !PLACEHOLDER.test(value),
    );
    expect(values.length - filled.length).toBe(19);
    expect(filled).toEqual([
      [
        'returnPolicyCategory',
        'https://schema.org/MerchantReturnFiniteReturnWindow',
      ],
    ]);
  });

  it('passes both product checks once each placeholder is filled in', () => {
    const edited = code.replace(
      /"(REPLACE_WITH_[A-Z0-9_]+)"/g,
      (_, token: string) => {
        if (!Object.hasOwn(SAMPLES, token)) {
          throw new Error(`No sample for ${token}`);
        }
        return JSON.stringify(SAMPLES[token]);
      },
    );
    expect(edited).not.toContain('"REPLACE_WITH_');
    expect(productCheckStatuses(edited)).toEqual(['pass', 'pass']);
  });
});

describe('the WordPress snippet', () => {
  const { code } = snippet('wordpress');
  const TERM_VARIABLES = [
    'return_country',
    'return_days',
    'shipping_country',
    'shipping_cost',
    'currency',
  ];
  // A product as the filter sees it, with the one method the snippet calls.
  const PRODUCT = "new class { public function get_sku() { return 'AGC-8'; } }";
  const OFFER = {
    '@type': 'Offer',
    price: '28.00',
    priceCurrency: 'USD',
    availability: 'http://schema.org/InStock',
  };
  const MARKUP = {
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: 'Amber Glow Candle',
    offers: [OFFER, { ...OFFER, price: '42.00' }],
  };
  const RETURN_POLICY = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'US',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 30,
  };

  // What each term variable is first assigned, read from the syntax tree: the value of a
  // string literal, or the node of anything else.
  function termValues(source: string): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    const visit = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      const { kind, left, right } = node as {
        kind?: unknown;
        left?: { kind?: unknown; name?: unknown };
        right?: { kind?: unknown; value?: unknown };
      };
      const name = left?.name;
      if (
        kind === 'assign' &&
        left?.kind === 'variable' &&
        typeof name === 'string' &&
        TERM_VARIABLES.includes(name) &&
        !Object.hasOwn(values, name)
      ) {
        values[name] = right?.kind === 'string' ? right.value : right;
      }
      for (const child of Object.values(node)) visit(child);
    };
    visit(
      new Engine({ parser: { suppressErrors: false } }).parseCode(
        source,
        'snippet.php',
      ),
    );
    return values;
  }

  // The snippet with the term variable `name` set to `value`, as a merchant edits it.
  function withTerm(source: string, name: string, value: string): string {
    const start = source.indexOf(`$${name} `);
    const empty = " = '';";
    const at = source.indexOf(empty, start);
    if (start === -1 || at === -1 || source.slice(start, at).includes('=')) {
      throw new Error(`No empty $${name}`);
    }
    return `${source.slice(0, at)} = '${value}';${source.slice(at + empty.length)}`;
  }

  // What the filter returns for `markup`, as JSON.
  function filtered(source: string, markup: unknown): unknown {
    const json = Buffer.from(JSON.stringify(markup)).toString('base64');
    const output = runPhp(
      source,
      `json_encode( botside_product_structured_data( json_decode( base64_decode( '${json}' ), true ), ${PRODUCT} ) )`,
    );
    return output === null ? null : JSON.parse(output);
  }

  it('filters WooCommerce product data and starts every term empty', () => {
    expect(assertPhp(code).hooks).toEqual([
      'woocommerce_structured_data_product',
    ]);
    expect(termValues(code)).toEqual(
      Object.fromEntries(TERM_VARIABLES.map((name) => [name, ''])),
    );
  });

  it('is the same code in every context', () => {
    for (const ctx of Object.values(CONTRACT_CONTEXTS)) {
      expect(snippet('wordpress', ctx).code).toBe(code);
    }
  });

  it.skipIf(NO_PHP)(
    'adds the SKU and nothing else until the terms are filled in',
    () => {
      expect(filtered(code, MARKUP)).toEqual({ ...MARKUP, sku: 'AGC-8' });
      expect(filtered(code, { ...MARKUP, offers: OFFER })).toEqual({
        ...MARKUP,
        offers: OFFER,
        sku: 'AGC-8',
      });
      expect(filtered(code, { ...MARKUP, sku: 'KEPT' })).toEqual({
        ...MARKUP,
        sku: 'KEPT',
      });
    },
  );

  it.skipIf(NO_PHP)(
    'gives each offer the return policy once its two values are set',
    () => {
      const edited = withTerm(
        withTerm(code, 'return_country', 'US'),
        'return_days',
        '30',
      );
      expect(filtered(edited, MARKUP)).toEqual({
        ...MARKUP,
        offers: MARKUP.offers.map((offer) => ({
          ...offer,
          hasMerchantReturnPolicy: RETURN_POLICY,
        })),
        sku: 'AGC-8',
      });
      expect(filtered(edited, { ...MARKUP, offers: OFFER })).toEqual({
        ...MARKUP,
        offers: { ...OFFER, hasMerchantReturnPolicy: RETURN_POLICY },
        sku: 'AGC-8',
      });
    },
  );

  it.skipIf(NO_PHP)('returns markup that is not an array unchanged', () => {
    expect(filtered(code, 'not an array')).toBe('not an array');
    expect(filtered(code, null)).toBeNull();
  });

  it('warns about an SEO plugin and a missing WooCommerce where they apply', () => {
    const NOT_DETECTED = 'Botside did not detect WooCommerce';
    const fernhill = snippet('wordpress', FIXTURE_CONTEXTS.fernhill).caveats;
    expect(fernhill.filter((caveat) => caveat.includes('Yoast SEO'))).toEqual([
      expect.stringContaining('this filter changes nothing'),
    ]);
    expect(fernhill.join(' ')).not.toContain(NOT_DETECTED);

    const rankMath = makeFixContext({
      platform: 'wordpress',
      seoPlugin: 'rankmath',
    });
    expect(snippet('wordpress', rankMath).caveats.join(' ')).toContain(
      'Botside saw Rank Math on this site.',
    );

    const noShop = makeFixContext({ platform: 'wordpress' });
    expect(snippet('wordpress', noShop).caveats.join(' ')).toContain(
      NOT_DETECTED,
    );

    const html = snippet('wordpress').caveats.join(' ');
    expect(html).not.toContain('Botside saw');
    expect(html).not.toContain(NOT_DETECTED);
  });
});

describe('the Next.js snippet', () => {
  const { code } = snippet('nextjs');
  const REQUIRED = {
    name: 'Speckled Mug',
    description: 'A 12 oz stoneware mug with a speckled glaze.',
    url: 'https://shop.example/products/speckled-mug',
    images: ['https://shop.example/images/speckled-mug.jpg'],
    price: '18.00',
    currency: 'USD',
    inStock: true,
  };
  const FULL = {
    ...REQUIRED,
    brand: 'Brightside Ceramics',
    sku: 'SM-12',
    gtin: '2048112000127',
    rating: { value: 4.8, count: 86 },
    returnPolicy: { country: 'US', days: 30 },
    shipping: { country: 'US', cost: '6.00' },
  };

  interface ScriptElement {
    props: { type: string; dangerouslySetInnerHTML: { __html: string } };
  }

  // The element ProductJsonLd renders for `product`, with its text checked for "<".
  function render(product: unknown): { type: string; html: string } {
    const component = evaluateTs(code).ProductJsonLd as (props: {
      product: unknown;
    }) => ScriptElement;
    const { props } = component({ product });
    const html = props.dangerouslySetInnerHTML.__html;
    expect(html).not.toContain('<');
    return { type: props.type, html };
  }

  it('type-checks against the installed Next.js', () => {
    expect(() =>
      assertNextTypes(code, 'components/product-json-ld.tsx'),
    ).not.toThrow();
  });

  it('renders a JSON-LD script that passes both product checks', () => {
    const { type, html } = render(FULL);
    expect(type).toBe('application/ld+json');
    expect(productCheckStatuses(`${OPEN}${html}${CLOSE}`)).toEqual([
      'pass',
      'pass',
    ]);
  });

  it('leaves out the rating and the terms when the record has none', () => {
    const json = JSON.parse(render(REQUIRED).html) as ProductJson;
    expect(json).not.toHaveProperty('aggregateRating');
    expect(json.offers).not.toHaveProperty('hasMerchantReturnPolicy');
    expect(json.offers).not.toHaveProperty('shippingDetails');
  });

  it('keeps a hostile name inside a JSON string', () => {
    const json = JSON.parse(render({ ...FULL, name: HOSTILE }).html);
    expect((json as ProductJson).name).toBe(HOSTILE);
  });
});

describe('the caveat on what the scan found missing', () => {
  function missingCaveats(ctx: FixContext): Record<string, string[]> {
    return Object.fromEntries(
      PLATFORMS.map((platform) => [
        platform,
        snippet(platform, ctx).caveats.filter((caveat) =>
          caveat.startsWith('Botside found'),
        ),
      ]),
    );
  }

  function onEveryPlatform(caveats: string[]): Record<string, string[]> {
    return Object.fromEntries(PLATFORMS.map((platform) => [platform, caveats]));
  }

  it("names tidewater's gaps on every platform", () => {
    expect(missingCaveats(FIXTURE_CONTEXTS.tidewater)).toEqual(
      onEveryPlatform([
        "Botside found these missing from the product's structured data: ratings, shipping details and a return policy.",
      ]),
    );
  });

  it('names the required gaps first, each in its own words', () => {
    const ctx = makeFixContext({
      product: {
        missingRequired: ['offers.price', 'image'],
        missingRecommended: ['identifier', 'brand'],
      },
    });
    expect(missingCaveats(ctx)).toEqual(
      onEveryPlatform([
        "Botside found these missing from the product's structured data: an image, a price above zero, a brand and a product identifier.",
      ]),
    );
  });

  it('says so when the page has no Product structured data', () => {
    const ctx = makeFixContext({ product: { missingRequired: ['Product'] } });
    expect(missingCaveats(ctx)).toEqual(
      onEveryPlatform([
        'Botside found no Product structured data on the product page it read.',
      ]),
    );
  });

  it('drops names it does not know, and is left out without gaps', () => {
    const none = onEveryPlatform([]);
    expect(missingCaveats(hostileContext(FIXTURE_CONTEXTS.tidewater))).toEqual(
      none,
    );
    expect(missingCaveats(makeFixContext())).toEqual(none);
    expect(missingCaveats(makeFixContext({ product: {} }))).toEqual(none);
  });
});
