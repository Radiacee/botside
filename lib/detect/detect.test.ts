import { describe, expect, it } from 'vitest';
import type { Platform } from '@/lib/ids';
import type {
  FetchOk,
  FetchResult,
  PageFacts,
  PlatformDetection,
} from '@/lib/types';
import {
  failFetch,
  makePage,
  okFetch,
  type DeepPartial,
} from '@/test/helpers/snapshot';
import { detectChallenge, detectChallengePage } from './challenge';
import { UNKNOWN_DETECTION, detectPlatform } from './platform';
import { PRODUCT_PATH_RE, detectSiteType } from './site-type';
import { detectWidgets } from './widgets';

/* inputs */

const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8' };
const HEALTHY_HTML = makePage().html ?? '';

// The healthy page with `snippet` added at the end of its body.
function withSnippet(snippet: string): string {
  return HEALTHY_HTML.replace('</body>', `${snippet}\n</body>`);
}

// The healthy page's facts with `overrides`: maps such as `htmlAttrs` and arrays replace
// the defaults whole.
function pageFacts(overrides: DeepPartial<PageFacts> = {}): PageFacts {
  const { facts } = makePage({ facts: overrides });
  if (facts === null) throw new Error('makePage() returned no facts');
  return facts;
}

interface PlatformInput {
  html?: string; // added to the healthy page
  headers?: Record<string, string>; // added to a text/html content type
  facts?: DeepPartial<PageFacts>;
}

function platformOf(input: PlatformInput = {}): PlatformDetection {
  return detectPlatform({
    html: withSnippet(input.html ?? ''),
    headers: { ...HTML_HEADERS, ...input.headers },
    facts: pageFacts(input.facts),
  });
}

/* detectPlatform */

const SIGNAL_CASES: {
  platform: Platform;
  signal: string;
  via: string;
  input: PlatformInput;
}[] = [
  {
    platform: 'shopify',
    signal: 'header powered-by: Shopify',
    via: 'the powered-by header',
    input: { headers: { 'powered-by': 'Shopify' } },
  },
  {
    platform: 'shopify',
    signal: 'header x-shopid',
    via: 'the x-shopid header',
    input: { headers: { 'x-shopid': '73412' } },
  },
  {
    platform: 'shopify',
    signal: 'Shopify CDN asset',
    via: 'a cdn.shopify.com image',
    input: {
      html: '<img src="https://cdn.shopify.com/s/files/1/0734/files/mug.jpg" alt="A mug">',
    },
  },
  {
    platform: 'shopify',
    signal: 'Shopify CDN asset',
    via: 'a /cdn/shop/ stylesheet',
    input: {
      html: '<link rel="stylesheet" href="/cdn/shop/t/4/assets/base.css">',
    },
  },
  {
    platform: 'shopify',
    signal: 'inline Shopify object',
    via: 'window.Shopify',
    input: { html: '<script>window.Shopify = window.Shopify || {};</script>' },
  },
  {
    platform: 'shopify',
    signal: 'inline Shopify object',
    via: 'Shopify.theme',
    input: { html: '<script>Shopify.theme = {"name":"Horizon"};</script>' },
  },
  {
    platform: 'shopify',
    signal: 'class or id shopify-section',
    via: 'a class',
    input: {
      html: '<div class="shopify-section section-header"><p>Header</p></div>',
    },
  },
  {
    platform: 'shopify',
    signal: 'class or id shopify-section',
    via: 'an id',
    input: {
      html: '<section id="shopify-section-template--main"><p>Main</p></section>',
    },
  },
  {
    platform: 'webflow',
    signal: 'html attribute data-wf-site',
    via: 'the html element',
    input: {
      facts: {
        htmlAttrs: { lang: 'en', 'data-wf-site': '6650a1b2c3d4e5f6a7b8c9d0' },
      },
    },
  },
  {
    platform: 'webflow',
    signal: 'html attribute data-wf-page',
    via: 'the html element',
    input: {
      facts: {
        htmlAttrs: { lang: 'en', 'data-wf-page': '6650a1b2c3d4e5f6a7b8c9d1' },
      },
    },
  },
  {
    platform: 'webflow',
    signal: 'generator meta: Webflow',
    via: 'the page facts',
    input: { facts: { generator: 'Webflow' } },
  },
  {
    platform: 'webflow',
    signal: 'asset URL on website-files.com',
    via: 'a stylesheet',
    input: {
      html: '<link rel="stylesheet" href="https://cdn.prod.website-files.com/6650a1b2c3d4/css/site.css">',
    },
  },
  {
    platform: 'wordpress',
    signal: 'generator meta: WordPress',
    via: 'the page facts',
    input: { facts: { generator: 'WordPress 6.7.1' } },
  },
  {
    platform: 'wordpress',
    signal: 'generator meta: WordPress',
    via: 'a second generator meta in the HTML',
    input: {
      facts: { generator: 'Example Stats 1.4.0' },
      html: '<meta content="WordPress 6.7.1" name="generator">',
    },
  },
  {
    platform: 'wordpress',
    signal: 'wp-content or wp-includes path',
    via: '/wp-content/',
    input: {
      html: '<link rel="stylesheet" href="https://fernhill.example/wp-content/themes/fern/style.css">',
    },
  },
  {
    platform: 'wordpress',
    signal: 'wp-content or wp-includes path',
    via: '/wp-includes/',
    input: {
      html: '<script src="https://fernhill.example/wp-includes/js/wp-embed.min.js"></script>',
    },
  },
  {
    platform: 'wordpress',
    signal: 'link rel https://api.w.org/',
    via: 'the REST API link',
    input: {
      html: '<link rel="https://api.w.org/" href="https://fernhill.example/wp-json/">',
    },
  },
  {
    platform: 'nextjs',
    signal: 'header x-powered-by: Next.js',
    via: 'the x-powered-by header',
    input: { headers: { 'x-powered-by': 'Next.js' } },
  },
  {
    platform: 'nextjs',
    signal: 'Next.js static asset',
    via: 'a /_next/static/ script',
    input: {
      html: '<script src="/_next/static/chunks/main-app.js" async></script>',
    },
  },
  {
    platform: 'nextjs',
    signal: 'inline Next.js data',
    via: '__NEXT_DATA__',
    input: {
      html: '<script id="__NEXT_DATA__" type="application/json">{"props":{}}</script>',
    },
  },
  {
    platform: 'nextjs',
    signal: 'inline Next.js data',
    via: 'self.__next_f',
    input: {
      html: '<script>(self.__next_f = self.__next_f || []).push([0]);</script>',
    },
  },
];

// One signal for each platform, for the tie tests.
const ONE_SIGNAL = {
  shopify: { headers: { 'x-shopid': '73412' } },
  wordpress: {
    html: '<link rel="stylesheet" href="/wp-content/themes/fern/style.css">',
  },
  webflow: { facts: { generator: 'Webflow' } },
  nextjs: { html: '<script src="/_next/static/chunks/main-app.js"></script>' },
} satisfies Record<Exclude<Platform, 'html'>, PlatformInput>;

function combine(...inputs: PlatformInput[]): PlatformInput {
  return {
    html: inputs.map((input) => input.html ?? '').join('\n'),
    headers: Object.assign({}, ...inputs.map((input) => input.headers)),
    facts: Object.assign({}, ...inputs.map((input) => input.facts)),
  };
}

// Three WordPress signals: the generator in the facts, a REST API link and a theme asset.
const WORDPRESS_HTML = [
  '<link rel="https://api.w.org/" href="https://fernhill.example/wp-json/">',
  '<link rel="stylesheet" href="https://fernhill.example/wp-content/themes/fern/style.css">',
].join('\n');
const WORDPRESS: PlatformInput = {
  facts: { generator: 'WordPress 6.7.1' },
  html: WORDPRESS_HTML,
};

describe('detectPlatform', () => {
  it.each(SIGNAL_CASES)(
    '$platform: "$signal" from $via',
    ({ platform, signal, input }) => {
      expect(platformOf(input)).toMatchObject({
        platform,
        confidence: 'medium',
        signals: [signal],
      });
    },
  );

  it('returns UNKNOWN_DETECTION for a page without signals', () => {
    const detection = detectPlatform({
      html: HEALTHY_HTML,
      headers: HTML_HEADERS,
      facts: pageFacts(),
    });
    expect(detection).toEqual(UNKNOWN_DETECTION);
    expect(detection).not.toBe(UNKNOWN_DETECTION);
  });

  it('describes an unknown page as plain HTML with low confidence', () => {
    expect(UNKNOWN_DETECTION).toEqual({
      platform: 'html',
      confidence: 'low',
      signals: [],
      theme: null,
      ecommerce: false,
      woocommerce: false,
      seoPlugin: null,
    });
  });

  describe('confidence', () => {
    it('is high with two distinct signals', () => {
      expect(
        platformOf({
          headers: { 'powered-by': 'Shopify', 'x-shopid': '73412' },
        }),
      ).toMatchObject({
        platform: 'shopify',
        confidence: 'high',
        signals: ['header powered-by: Shopify', 'header x-shopid'],
      });
    });

    it('counts a signal once, however many of its markers appear', () => {
      const html = [
        '<img src="https://cdn.shopify.com/s/files/1/0734/files/mug.jpg" alt="A mug">',
        '<link rel="stylesheet" href="/cdn/shop/t/4/assets/base.css">',
      ].join('\n');
      expect(platformOf({ html })).toMatchObject({
        confidence: 'medium',
        signals: ['Shopify CDN asset'],
      });
    });

    it('lists every signal that fired, in table order', () => {
      const detection = platformOf({
        headers: { 'x-shopid': '73412', 'powered-by': 'Shopify' },
        html: [
          '<section id="shopify-section-template--main"></section>',
          '<script>Shopify.theme = {"name":"Horizon"};</script>',
          '<img src="https://cdn.shopify.com/s/files/1/0734/files/mug.jpg" alt="A mug">',
        ].join('\n'),
      });
      expect(detection).toMatchObject({
        confidence: 'high',
        signals: [
          'header powered-by: Shopify',
          'header x-shopid',
          'Shopify CDN asset',
          'inline Shopify object',
          'class or id shopify-section',
        ],
      });
    });
  });

  describe('ties', () => {
    it.each([
      [['shopify', 'wordpress'], 'shopify'],
      [['wordpress', 'webflow'], 'wordpress'],
      [['webflow', 'nextjs'], 'webflow'],
      [['nextjs', 'webflow', 'wordpress', 'shopify'], 'shopify'],
    ] as const)('between %j go to %s', (platforms, winner) => {
      const input = combine(...platforms.map((p) => ONE_SIGNAL[p]));
      expect(platformOf(input)).toMatchObject({
        platform: winner,
        confidence: 'medium',
      });
    });

    it('do not override a platform with more signals', () => {
      const input = combine(ONE_SIGNAL.shopify, ONE_SIGNAL.nextjs, {
        headers: { 'x-powered-by': 'Next.js' },
      });
      expect(platformOf(input)).toMatchObject({
        platform: 'nextjs',
        confidence: 'high',
      });
    });
  });

  describe('Shopify theme', () => {
    const themeOf = (script: string) =>
      platformOf({ html: `<script>${script}</script>` }).theme;

    it('is the schema_name of the Shopify.theme object', () => {
      expect(
        themeOf('Shopify.theme = {"name":"Horizon","schema_name":"Horizon"};'),
      ).toBe('Horizon');
    });

    it('prefers schema_name to the name of a renamed copy', () => {
      expect(
        themeOf(
          'Shopify.theme = {"name":"Horizon (summer copy)","id":1,"schema_name":"Horizon","role":"main"};',
        ),
      ).toBe('Horizon');
    });

    it('falls back to name', () => {
      expect(
        themeOf(
          'Shopify.theme = {"name":"Tidewater custom","schema_name":null};',
        ),
      ).toBe('Tidewater custom');
      expect(themeOf('Shopify.theme={"name":"Tidewater custom"}')).toBe(
        'Tidewater custom',
      );
    });

    it('reads past braces and quotes inside strings', () => {
      expect(
        themeOf(
          'Shopify.theme = {"name":"Brace } and \\" quote","schema_name":"Horizon"};',
        ),
      ).toBe('Horizon');
    });

    it('is null when the object cannot be read', () => {
      expect(themeOf('Shopify.theme = {"name":"Horizon"')).toBeNull();
      expect(themeOf('Shopify.theme = {name: Horizon};')).toBeNull();
      expect(
        themeOf('Shopify.theme = {"name":"","schema_name":""};'),
      ).toBeNull();
    });

    it('is read only on Shopify', () => {
      const input = combine(WORDPRESS, {
        html: '<script>Shopify.theme = {"name":"Horizon"};</script>',
      });
      expect(platformOf(input)).toMatchObject({
        platform: 'wordpress',
        theme: null,
      });
    });
  });

  describe('WooCommerce and ecommerce', () => {
    it('flags WooCommerce from the body class', () => {
      const input: PlatformInput = {
        ...WORDPRESS,
        facts: {
          generator: 'WordPress 6.7.1',
          bodyClasses: ['product-template-default', 'woocommerce'],
        },
      };
      expect(platformOf(input)).toMatchObject({
        platform: 'wordpress',
        woocommerce: true,
        ecommerce: true,
      });
    });

    it('flags WooCommerce from its generator meta', () => {
      const input = combine(WORDPRESS, {
        html: '<meta name="generator" content="WooCommerce 9.4.2">',
      });
      expect(platformOf(input)).toMatchObject({
        platform: 'wordpress',
        woocommerce: true,
        ecommerce: true,
      });
    });

    it('does not flag a WordPress site without WooCommerce', () => {
      expect(platformOf(WORDPRESS)).toMatchObject({
        platform: 'wordpress',
        confidence: 'high',
        woocommerce: false,
        ecommerce: false,
      });
    });

    it('reads WooCommerce only on WordPress', () => {
      const woocommerce = { facts: { bodyClasses: ['woocommerce'] } };
      expect(platformOf(woocommerce)).toEqual(UNKNOWN_DETECTION);
      expect(platformOf(combine(ONE_SIGNAL.nextjs, woocommerce))).toMatchObject(
        { platform: 'nextjs', woocommerce: false, ecommerce: false },
      );
    });

    it.each([
      ['shopify', true],
      ['webflow', false],
      ['nextjs', false],
    ] as const)('marks %s as ecommerce: %s', (platform, ecommerce) => {
      expect(platformOf(ONE_SIGNAL[platform])).toMatchObject({
        platform,
        ecommerce,
        woocommerce: false,
      });
    });
  });

  describe('SEO plugin', () => {
    it.each([
      [
        '<!-- This site is optimized with the Yoast SEO plugin v24.0 -->',
        'yoast',
      ],
      ['<!-- Search Engine Optimization by Rank Math PRO -->', 'rankmath'],
    ])('reads %s as %s', (comment, plugin) => {
      expect(platformOf(combine(WORDPRESS, { html: comment }))).toMatchObject({
        platform: 'wordpress',
        seoPlugin: plugin,
      });
    });

    it('ignores the names outside comments', () => {
      const input = combine(WORDPRESS, {
        html: '<p>We moved from Yoast SEO to Rank Math last year.</p>',
      });
      expect(platformOf(input).seoPlugin).toBeNull();
    });

    it('is read only on WordPress', () => {
      const input = combine(ONE_SIGNAL.nextjs, {
        html: '<!-- This site is optimized with the Yoast SEO plugin v24.0 -->',
      });
      expect(platformOf(input)).toMatchObject({
        platform: 'nextjs',
        seoPlugin: null,
      });
    });
  });
});

/* detectSiteType */

interface TypeInput {
  url?: string;
  ecommerce?: boolean;
  nodeTypes?: string[][];
  ogType?: string;
  links?: string[];
}

const SHOP_DETECTION: PlatformDetection = {
  ...UNKNOWN_DETECTION,
  platform: 'shopify',
  confidence: 'high',
  signals: ['header powered-by: Shopify', 'header x-shopid'],
  ecommerce: true,
};

function typesOf(input: TypeInput = {}) {
  return detectSiteType({
    detection: input.ecommerce ? SHOP_DETECTION : UNKNOWN_DETECTION,
    facts: pageFacts({
      og: { 'og:title': 'Speckled mugs', 'og:type': input.ogType ?? 'website' },
      links: (input.links ?? []).map((href) => ({ href, text: 'Link' })),
    }),
    structured: {
      blocks: [],
      nodes: (input.nodeTypes ?? []).map((types) => ({ types, data: {} })),
      microdataTypes: [],
    },
    url: input.url ?? 'https://shop.example/about',
  });
}

describe('detectSiteType', () => {
  describe('site type', () => {
    it.each<[string, TypeInput]>([
      ['a platform that sells', { ecommerce: true }],
      ['a Product node', { nodeTypes: [['Product']] }],
      ['a ProductGroup node', { nodeTypes: [['ProductGroup']] }],
      ['og:type product', { ogType: 'product' }],
      ['a link to /cart', { links: ['https://shop.example/cart'] }],
      [
        'a link under /cart/',
        { links: ['https://shop.example/cart/add?id=1'] },
      ],
      [
        'a link to /cart beside links under /products/',
        {
          links: [
            'https://shop.example/products/speckled-mug',
            'https://shop.example/cart',
          ],
        },
      ],
      [
        'a link to a localised cart',
        { links: ['https://shop.example/en-ca/cart'] },
      ],
    ])('is a store with %s', (_, input) => {
      expect(typesOf(input).siteType).toBe('store');
    });

    it.each<[string, TypeInput]>([
      ['no store signal', {}],
      ['a link to /cartoons', { links: ['https://shop.example/cartoons'] }],
      [
        "a link to another site's product",
        { links: ['https://shop.other.example/products/x'] },
      ],
      ['a link that does not parse', { links: ['http://[::1'] }],
      ['only other node types', { nodeTypes: [['Organization'], ['WebSite']] }],
      ['og:type article', { ogType: 'article' }],
      // A software company's marketing site names its offerings /products/<name> too, so
      // product links alone are no sign of a store (calibration, first run).
      [
        'only links under /products/',
        {
          links: [
            'https://shop.example/products/previews',
            'https://shop.example/en-us/products/observability',
          ],
        },
      ],
    ])('is a site with %s', (_, input) => {
      expect(typesOf(input).siteType).toBe('site');
    });
  });

  describe('page type', () => {
    it.each<[string, TypeInput]>([
      [
        'a Product node, even at /',
        { url: 'https://shop.example/', nodeTypes: [['Product']] },
      ],
      ['a ProductGroup node', { nodeTypes: [['ProductGroup']] }],
      ['og:type product', { ogType: 'product' }],
      [
        'a /products/ path',
        { url: 'https://shop.example/products/speckled-mug' },
      ],
      [
        'a /product/ path',
        { url: 'https://shop.example/product/monstera-deliciosa/' },
      ],
      [
        'a localised product path',
        { url: 'https://shop.example/en-ca/products/speckled-mug' },
      ],
    ])('is a product page with %s', (_, input) => {
      expect(typesOf(input).pageType).toBe('product');
    });

    it.each([
      'https://shop.example/',
      'https://shop.example/?ref=newsletter',
      'https://shop.example/en-us/',
      'https://shop.example/en',
      'https://shop.example/fr-CA',
    ])('is the home page at %s', (url) => {
      expect(typesOf({ url }).pageType).toBe('home');
    });

    it.each([
      'https://shop.example/about',
      'https://shop.example/products/',
      'https://shop.example/products/speckled-mug/reviews',
      'https://shop.example/collections/mugs/products/speckled-mug',
      'https://shop.example/blog/en/',
      'not a url',
    ])('is another page at %s', (url) => {
      expect(typesOf({ url }).pageType).toBe('other');
    });
  });
});

describe('PRODUCT_PATH_RE', () => {
  it('is the pattern the brief gives', () => {
    expect(PRODUCT_PATH_RE).toEqual(
      /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products?\/[^/]+\/?$/i,
    );
  });

  it.each([
    '/products/speckled-mug',
    '/product/monstera-deliciosa/',
    '/en/products/speckled-mug',
    '/en-ca/product/speckled-mug',
  ])('matches %s', (path) => {
    expect(PRODUCT_PATH_RE.test(path)).toBe(true);
  });

  it.each([
    '/products/',
    '/products/speckled-mug/reviews',
    '/collections/mugs/products/speckled-mug',
    '/shop/products/speckled-mug',
  ])('does not match %s', (path) => {
    expect(PRODUCT_PATH_RE.test(path)).toBe(false);
  });
});

/* detectWidgets */

function widgetsOf(snippet: string) {
  return detectWidgets({ html: withSnippet(snippet), facts: pageFacts() });
}

describe('detectWidgets', () => {
  it.each([
    [
      'Judge.me',
      'cdn.judge.me',
      '<script src="https://cdn.judge.me/widget_preloader.js" defer></script>',
    ],
    [
      'Judge.me',
      'class prefix jdgm-',
      '<div class="jdgm-widget jdgm-review-widget" data-id="1"></div>',
    ],
    [
      'Yotpo',
      'staticw2.yotpo.com',
      '<script src="https://staticw2.yotpo.com/AbC123/widget.js" async></script>',
    ],
    [
      'Yotpo',
      'class yotpo',
      '<div class="yotpo yotpo-main-widget" data-product-id="1"></div>',
    ],
    [
      'Loox',
      'loox.io',
      '<script src="https://loox.io/widget/AbC123/loox.js" async></script>',
    ],
    [
      'Stamped',
      'stamped.io',
      '<script src="https://cdn1.stamped.io/files/widget.min.js"></script>',
    ],
    [
      'Okendo',
      'okendo.io',
      '<script src="https://cdn-static.okendo.io/reviews-widget-plus/js/okendo-reviews.js"></script>',
    ],
    [
      'Okendo',
      'class prefix oke-',
      '<div class="oke-reviews-widget" data-oke-widget></div>',
    ],
    [
      'Trustpilot',
      'widget.trustpilot.com',
      '<script src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js" async></script>',
    ],
    [
      'Trustpilot',
      'class trustpilot-widget',
      "<div class='trustpilot-widget' data-template-id='1'></div>",
    ],
    [
      'Shopify Product Reviews',
      'shopify-product-reviews',
      '<div id="shopify-product-reviews" data-id="1"></div>',
    ],
    [
      'Shopify Product Reviews',
      'class prefix spr-',
      '<span class=spr-badge data-rating="0.0"></span>',
    ],
  ])('finds %s by %s', (vendor, signal, snippet) => {
    expect(widgetsOf(snippet)).toEqual({ reviewLoaders: [{ vendor, signal }] });
  });

  it('matches an exact class name only as a whole class', () => {
    expect(
      widgetsOf('<div class="yotpo-reviews trustpilot-widgets"></div>'),
    ).toEqual({ reviewLoaders: [] });
  });

  it('reads class names only from class attributes', () => {
    expect(
      widgetsOf(
        '<p>Reviews used to load here (jdgm-widget).</p><div data-class="oke-reviews"></div>',
      ),
    ).toEqual({ reviewLoaders: [] });
  });

  it('names one signal per vendor, preferring the loader host', () => {
    expect(
      widgetsOf(
        '<script src="https://cdn.judge.me/widget_preloader.js"></script><div class="jdgm-widget"></div>',
      ),
    ).toEqual({
      reviewLoaders: [{ vendor: 'Judge.me', signal: 'cdn.judge.me' }],
    });
  });

  it('lists several loaders in table order', () => {
    expect(
      widgetsOf(
        '<div class="trustpilot-widget"></div><script src="https://cdn.judge.me/widget_preloader.js"></script>',
      ),
    ).toEqual({
      reviewLoaders: [
        { vendor: 'Judge.me', signal: 'cdn.judge.me' },
        { vendor: 'Trustpilot', signal: 'class trustpilot-widget' },
      ],
    });
  });

  it('finds no loader on a page without one', () => {
    expect(detectWidgets({ html: HEALTHY_HTML, facts: pageFacts() })).toEqual({
      reviewLoaders: [],
    });
  });
});

/* detectChallenge */

function response(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): FetchOk {
  return okFetch('https://guarded-shop.example/', body, {
    status,
    headers: { ...HTML_HEADERS, ...headers },
  });
}

// A challenge interstitial with this title.
function interstitial(title: string, extra = ''): string {
  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body><p>Checking the connection.</p>${extra}</body></html>`;
}

// Scripts that the two services also add to ordinary pages.
const CLOUDFLARE_DETECTIONS = withSnippet(
  "<script>(function(){var s=document.createElement('script');s.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';document.head.appendChild(s);})();</script>",
);
const IMPERVA_SCRIPT = withSnippet(
  '<script src="/_Incapsula_Resource?SWJIYLWA=719d34d31c8e3a6e6fffd425f7e032f3" async></script>',
);

describe('detectChallenge', () => {
  it.each<[string, FetchOk, string | null, string]>([
    [
      'the cf-mitigated header',
      response(403, interstitial('Access check'), {
        'cf-mitigated': 'challenge',
      }),
      'Cloudflare',
      'header cf-mitigated: challenge',
    ],
    [
      'the cf-mitigated header on a 200',
      response(200, HEALTHY_HTML, { 'cf-mitigated': 'challenge' }),
      'Cloudflare',
      'header cf-mitigated: challenge',
    ],
    [
      'a 403 titled "Just a moment..."',
      response(403, interstitial('Just a moment...')),
      'Cloudflare',
      'title "Just a moment..." (status 403)',
    ],
    [
      'a 503 titled "Just a moment..."',
      response(503, interstitial('  Just a moment...\n')),
      'Cloudflare',
      'title "Just a moment..." (status 503)',
    ],
    [
      'a 403 titled "Attention Required!"',
      response(403, interstitial('Attention Required! | Cloudflare')),
      'Cloudflare',
      'title "Attention Required!" (status 403)',
    ],
    [
      'the Cloudflare script on a 403',
      response(403, CLOUDFLARE_DETECTIONS),
      'Cloudflare',
      'body marker /cdn-cgi/challenge-platform/ (status 403)',
    ],
    [
      'a DataDome captcha',
      response(
        403,
        interstitial(
          'guarded-shop.example',
          '<script src="https://ct.captcha-delivery.com/c.js"></script>',
        ),
      ),
      'DataDome',
      'body marker captcha-delivery.com (status 403)',
    ],
    [
      'a PerimeterX captcha',
      response(
        403,
        interstitial('Access denied', '<div id="px-captcha"></div>'),
      ),
      'PerimeterX',
      'body marker px-captcha (status 403)',
    ],
    [
      'the Imperva script on a 403',
      response(403, IMPERVA_SCRIPT),
      'Imperva',
      'body marker _Incapsula_Resource (status 403)',
    ],
    [
      'the Imperva script on a 503',
      response(503, IMPERVA_SCRIPT),
      'Imperva',
      'body marker _Incapsula_Resource (status 503)',
    ],
    [
      'a DataDome captcha on a 429, naming the vendor',
      response(
        429,
        interstitial(
          'guarded-shop.example',
          '<script src="https://ct.captcha-delivery.com/c.js"></script>',
        ),
      ),
      'DataDome',
      'body marker captcha-delivery.com (status 429)',
    ],
    [
      'the x-vercel-mitigated header on a 429',
      response(429, interstitial('Vercel Security Checkpoint'), {
        'x-vercel-mitigated': 'challenge',
        'x-vercel-challenge-token': '2.1700000000.60.fictional-token',
      }),
      'Vercel',
      'header x-vercel-mitigated: challenge',
    ],
    [
      'the x-vercel-mitigated header on a 200',
      response(200, HEALTHY_HTML, { 'x-vercel-mitigated': ' Challenge ' }),
      'Vercel',
      'header x-vercel-mitigated: challenge',
    ],
    [
      'a 429 titled "Vercel Security Checkpoint"',
      response(429, interstitial('Vercel Security Checkpoint')),
      'Vercel',
      'title "Vercel Security Checkpoint" (status 429)',
    ],
    [
      'a 403 titled "Vercel Security Checkpoint"',
      response(403, interstitial('Vercel Security Checkpoint')),
      'Vercel',
      'title "Vercel Security Checkpoint" (status 403)',
    ],
    [
      'a 429',
      response(429, 'Too many requests', { 'content-type': 'text/plain' }),
      null,
      'status 429',
    ],
  ])('finds a challenge in %s', (_, result, vendor, signal) => {
    expect(detectChallenge(result)).toEqual({
      challenged: true,
      vendor,
      signal,
    });
  });

  it.each<[string, FetchResult]>([
    ['a normal 200', response(200, HEALTHY_HTML)],
    [
      'a 200 that loads the Cloudflare detection script',
      response(200, CLOUDFLARE_DETECTIONS),
    ],
    ['a 200 that loads the Imperva script', response(200, IMPERVA_SCRIPT)],
    [
      'a 200 titled "Just a moment..."',
      response(200, interstitial('Just a moment...')),
    ],
    [
      'a 404 titled "Just a moment..."',
      response(404, interstitial('Just a moment...')),
    ],
    ['a plain 404', response(404, 'Not found')],
    [
      'a 200 titled "Vercel Security Checkpoint"',
      response(200, interstitial('Vercel Security Checkpoint')),
    ],
    [
      'a 404 titled "Vercel Security Checkpoint"',
      response(404, interstitial('Vercel Security Checkpoint')),
    ],
    [
      'a 403 with x-vercel-mitigated set to another value',
      response(403, 'Forbidden', { 'x-vercel-mitigated': 'deny' }),
    ],
    [
      'a 404 carrying the Cloudflare detection script',
      response(404, CLOUDFLARE_DETECTIONS),
    ],
    ['a 500 carrying the Imperva script', response(500, IMPERVA_SCRIPT)],
    ['a timeout', failFetch('timeout')],
    ['a refused content type', failFetch('bad-content-type', 403)],
  ])('finds no challenge in %s', (_, result) => {
    expect(detectChallenge(result)).toEqual({
      challenged: false,
      vendor: null,
      signal: null,
    });
  });
});

/* hostile input */

describe('detectChallengePage', () => {
  it.each<[string, FetchOk, string]>([
    [
      'the cf-mitigated header',
      response(403, 'Forbidden', { 'cf-mitigated': 'challenge' }),
      'Cloudflare',
    ],
    [
      'the x-vercel-mitigated header',
      response(429, 'Busy', { 'x-vercel-mitigated': 'challenge' }),
      'Vercel',
    ],
    [
      'a 403 titled "Just a moment..."',
      response(403, interstitial('Just a moment...')),
      'Cloudflare',
    ],
    [
      'a 429 titled "Vercel Security Checkpoint"',
      response(429, interstitial('Vercel Security Checkpoint')),
      'Vercel',
    ],
  ])('finds a challenge page by %s', (_, result, vendor) => {
    expect(detectChallengePage(result)).toMatchObject({
      challenged: true,
      vendor,
    });
  });

  // Services inject these scripts into a site's own pages, error pages included.
  it.each<[string, FetchResult]>([
    ['the Cloudflare script on a 403', response(403, CLOUDFLARE_DETECTIONS)],
    ['the Imperva script on a 503', response(503, IMPERVA_SCRIPT)],
    ['a bare 429', response(429, 'Too many requests')],
    ['a timeout', failFetch('timeout')],
  ])('does not count %s', (_, result) => {
    expect(detectChallengePage(result)).toEqual({
      challenged: false,
      vendor: null,
      signal: null,
    });
  });
});

describe('hostile input', () => {
  const SIZE = 2 * 1024 * 1024;
  const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length));
  // Ends every input: finding its class and id means the class and id scans of the
  // platform and widget detectors read the whole input. It holds no > and no quote, so
  // it closes no tag or attribute value that an input leaves open.
  const LAST_TAG = '<div class=jdgm-widget id=shopify-section-footer';

  it.each([
    [
      'tags that never close',
      fill('<meta name="generator" content="x <title '),
    ],
    ['one tag that runs to the end', fill('<meta ') + '>'],
    ['unclosed comments', fill('<!-- Yoast SEO ')],
    ['an unclosed class attribute', '<div class="' + fill('jdgm-')],
    ['class attributes without values', fill(' class= id= ')],
    ['whitespace that never reaches =', '<div class' + fill(' ')],
    ['an endless Shopify.theme object', 'Shopify.theme = ' + fill('{"a":')],
    ['repeated Shopify.theme openers', fill('Shopify.theme = {"')],
  ])('scans %s quickly without throwing', (_, filler) => {
    const html = filler + LAST_TAG;
    const facts = pageFacts();
    const started = performance.now();
    const detection = detectPlatform({ html, headers: HTML_HEADERS, facts });
    // Forced onto Shopify, which reads the theme.
    detectPlatform({
      html,
      headers: { 'powered-by': 'Shopify', 'x-shopid': '73412' },
      facts,
    });
    // Forced onto WordPress, which reads the WooCommerce and SEO plugin flags.
    detectPlatform({
      html: `${WORDPRESS_HTML}\n${html}`,
      headers: HTML_HEADERS,
      facts: pageFacts({ generator: 'WordPress 6.7.1' }),
    });
    const widgets = detectWidgets({ html, facts });
    detectChallenge(response(403, html));
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(detection.signals).toContain('class or id shopify-section');
    expect(widgets.reviewLoaders).toContainEqual({
      vendor: 'Judge.me',
      signal: 'class prefix jdgm-',
    });
  });
});
