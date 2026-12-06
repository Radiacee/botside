import { AI_BOTS, type BotClass } from '@/lib/data/ai-bots';
import { PLACEHOLDER_ORIGIN } from '@/lib/fixes/escape';
import type { FixContext } from '@/lib/types';
import type { DeepPartial } from './snapshot';

// A string that breaks out of every context a fix writes into: a script
// element, Liquid output and tags, PHP, an attribute and a SQL-ish comment.
export const HOSTILE = `</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1; ?>"';--`;

// Pieces of HOSTILE that must never reach a fix's text unescaped.
export const HOSTILE_MARKERS = [
  '<script>alert',
  '</script><script',
  '{{ 7*7 }}',
  '{% raw %}',
  '<?php echo 1',
] as const;

const HEALTHY: FixContext = {
  platform: 'html',
  origin: 'https://healthy.example',
  host: 'healthy.example',
  siteName: 'Healthy Example',
  theme: null,
  siteType: 'site',
  pageType: 'home',
  woocommerce: false,
  seoPlugin: null,
  sitemapUrl: 'https://healthy.example/sitemap.xml',
  robots: {
    hasFile: true,
    blockedSearch: [],
    blockedUser: [],
    blockedTraining: [],
    policiesBlocked: false,
  },
  indexability: { metaNoindex: false, headerNoindex: false },
  product: null,
  metadata: { missing: [], inBodyOnly: [] },
  reviews: { vendors: [] },
  appShell: false,
  challengeVendor: null,
};

/**
 * A healthy plain-HTML site at https://healthy.example with a robots.txt that
 * blocks nothing and a sitemap. Overrides merge as in `makeSnapshot()`: objects
 * key by key, while arrays, primitives and null replace. A partial `product`
 * is completed with empty lists. Each call returns a fresh object.
 */
export function makeFixContext(
  overrides: DeepPartial<FixContext> = {},
): FixContext {
  return structuredClone(merged(HEALTHY, overrides) as FixContext);
}

type FixtureSite =
  | 'tidewater'
  | 'lumen'
  | 'northlight'
  | 'fernhill'
  | 'loopcart'
  | 'staging'
  | 'closed'
  | 'streamed'
  | 'guarded'
  | 'hostile';

/**
 * The fix context the engine builds for each fixture site's entry page, deep
 * frozen. Its test compares every entry with a real audit of the site.
 */
export const FIXTURE_CONTEXTS: Readonly<Record<FixtureSite, FixContext>> =
  deepFreeze({
    tidewater: makeFixContext({
      ...site('tidewater.example'),
      platform: 'shopify',
      siteName: 'Tidewater Coffee Roasters',
      theme: 'Driftline',
      siteType: 'store',
      robots: { policiesBlocked: true },
      product: {
        missingRecommended: [
          'rating',
          'shippingDetails',
          'hasMerchantReturnPolicy',
        ],
      },
    }),
    lumen: makeFixContext({
      ...site('lumen-candle.example'),
      platform: 'shopify',
      siteName: 'Lumen Candle Co.',
      theme: 'Wickline',
      siteType: 'store',
      pageType: 'product',
      robots: {
        blockedSearch: ['PerplexityBot'],
        blockedTraining: ['GPTBot', 'ClaudeBot'],
        policiesBlocked: true,
      },
      product: {
        missingRecommended: [
          'rating',
          'shippingDetails',
          'hasMerchantReturnPolicy',
        ],
      },
      reviews: { vendors: ['Judge.me'] },
    }),
    northlight: makeFixContext({
      ...site('northlight-studio.example'),
      platform: 'webflow',
      siteName: null,
      metadata: { missing: ['og:image'] },
    }),
    fernhill: makeFixContext({
      ...site('fernhill-botanics.example'),
      platform: 'wordpress',
      siteName: 'Fernhill Botanics',
      siteType: 'store',
      pageType: 'product',
      woocommerce: true,
      seoPlugin: 'yoast',
      sitemapUrl: 'https://fernhill-botanics.example/wp-sitemap.xml',
      product: {
        missingRecommended: ['shippingDetails', 'hasMerchantReturnPolicy'],
      },
    }),
    loopcart: makeFixContext({
      ...site('loopcart-app.example'),
      siteName: null,
      sitemapUrl: null,
      robots: { hasFile: false },
      metadata: {
        missing: ['description', 'og:title', 'og:description', 'og:image'],
      },
      appShell: true,
    }),
    staging: makeFixContext({
      ...site('staging-brightside.example'),
      siteName: 'Brightside Clay Studio',
      indexability: { metaNoindex: true, headerNoindex: true },
    }),
    closed: makeFixContext({
      ...site('closed-door.example'),
      siteName: null,
      sitemapUrl: null,
      robots: {
        blockedSearch: tokensOf('search'),
        blockedUser: tokensOf('user'),
        blockedTraining: tokensOf('training', 'control'),
      },
    }),
    streamed: makeFixContext({
      ...site('streamed-meta.example'),
      platform: 'nextjs',
      siteName: 'Streamed',
      // The engine names the sitemap it read: streamed lists it on its alias host.
      sitemapUrl: 'https://assets.streamed-meta.example/sitemaps/sitemap.xml',
      metadata: {
        inBodyOnly: [
          'title',
          'description',
          'og:title',
          'og:description',
          'og:image',
        ],
      },
    }),
    guarded: makeFixContext({
      ...site('guarded-shop.example'),
      siteName: null,
      challengeVendor: 'Cloudflare',
    }),
    hostile: makeFixContext({
      ...site('hostile.example'),
      siteName: HOSTILE,
      siteType: 'store',
      pageType: 'product',
      sitemapUrl: null,
      product: {
        missingRecommended: [
          'rating',
          'shippingDetails',
          'hasMerchantReturnPolicy',
        ],
      },
    }),
  });

/** `base` with HOSTILE in every string and `[HOSTILE]` in every string array. */
export function hostileContext(
  base: FixContext = makeFixContext(),
): FixContext {
  return withStrings(base, sameStrings(HOSTILE, HOSTILE, HOSTILE, [HOSTILE]));
}

/** `base` with the placeholder origin, null in every other string, empty arrays. */
export function blankContext(base: FixContext = makeFixContext()): FixContext {
  return withStrings(
    base,
    sameStrings(PLACEHOLDER_ORIGIN, new URL(PLACEHOLDER_ORIGIN).host, null, []),
  );
}

/**
 * `base` with another plain value in every string, one that escape.ts and
 * vocabulary.ts keep: another origin and host, site name and theme, a sitemap
 * URL on that origin, a known challenge vendor, and known names in the
 * product, metadata and review arrays. The crawler lists name a crawler that
 * is not an AI_BOTS token, since which tokens they name may change a snippet
 * (S1).
 */
export function plainContext(base: FixContext = makeFixContext()): FixContext {
  return withStrings(base, {
    origin: 'https://other-shop.example',
    host: 'other-shop.example',
    siteName: 'Other Shop',
    theme: 'Other Theme',
    sitemapUrl: 'https://other-shop.example/sitemap.xml',
    challengeVendor: 'Cloudflare',
    crawlers: ['Nutch'],
    missingRequired: ['image'],
    missingRecommended: ['rating'],
    missingMetadata: ['og:image'],
    inBodyOnly: ['description'],
    vendors: ['Judge.me'],
  });
}

/** Freezes `value` and everything it holds; returns `value`. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// The strings and string arrays of a fix context; `crawlers` fills all three
// robots lists.
interface ContextStrings {
  origin: string;
  host: string;
  siteName: string | null;
  theme: string | null;
  sitemapUrl: string | null;
  challengeVendor: string | null;
  crawlers: readonly string[];
  missingRequired: readonly string[];
  missingRecommended: readonly string[];
  missingMetadata: readonly string[];
  inBodyOnly: readonly string[];
  vendors: readonly string[];
}

// One value for every nullable string and one list for every array.
function sameStrings(
  origin: string,
  host: string,
  text: string | null,
  list: readonly string[],
): ContextStrings {
  return {
    origin,
    host,
    siteName: text,
    theme: text,
    sitemapUrl: text,
    challengeVendor: text,
    crawlers: list,
    missingRequired: list,
    missingRecommended: list,
    missingMetadata: list,
    inBodyOnly: list,
    vendors: list,
  };
}

// Every string of the context replaced, every boolean and enum of `base` kept.
// The literal names each field, so a new field fails to compile here.
function withStrings(base: FixContext, strings: ContextStrings): FixContext {
  return {
    platform: base.platform,
    origin: strings.origin,
    host: strings.host,
    siteName: strings.siteName,
    theme: strings.theme,
    siteType: base.siteType,
    pageType: base.pageType,
    woocommerce: base.woocommerce,
    seoPlugin: base.seoPlugin,
    sitemapUrl: strings.sitemapUrl,
    robots: {
      hasFile: base.robots.hasFile,
      blockedSearch: [...strings.crawlers],
      blockedUser: [...strings.crawlers],
      blockedTraining: [...strings.crawlers],
      policiesBlocked: base.robots.policiesBlocked,
    },
    indexability: {
      metaNoindex: base.indexability.metaNoindex,
      headerNoindex: base.indexability.headerNoindex,
    },
    product:
      base.product === null
        ? null
        : {
            missingRequired: [...strings.missingRequired],
            missingRecommended: [...strings.missingRecommended],
          },
    metadata: {
      missing: [...strings.missingMetadata],
      inBodyOnly: [...strings.inBodyOnly],
    },
    reviews: { vendors: [...strings.vendors] },
    appShell: base.appShell,
    challengeVendor: strings.challengeVendor,
  };
}

// A fixture site's origin, host and the sitemap the engine finds at its root.
function site(host: string): DeepPartial<FixContext> {
  const origin = `https://${host}`;
  return { origin, host, sitemapUrl: `${origin}/sitemap.xml` };
}

function tokensOf(...classes: BotClass[]): string[] {
  return AI_BOTS.filter((bot) => classes.includes(bot.class)).map(
    (bot) => bot.token,
  );
}

// The merge of makeReport()'s fix-context patch (test/helpers/report.ts).
function merged(base: unknown, patch: unknown, key?: string): unknown {
  if (patch === undefined) return base;
  if (!isPlainObject(patch)) return patch;
  const target = isPlainObject(base) ? base : blankFor(key);
  const result: Record<string, unknown> = { ...target };
  for (const [name, value] of Object.entries(patch)) {
    result[name] = merged(target[name], value, name);
  }
  return result;
}

// `product` is the only field that may be null and holds an object.
function blankFor(key: string | undefined): Record<string, unknown> {
  if (key === 'product') return { missingRequired: [], missingRecommended: [] };
  throw new Error(`No default to complete the partial "${key}" override`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
