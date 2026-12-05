import type { Platform } from '../ids';
import type { PageFacts, PlatformDetection } from '../types';
import { attributeValues, htmlComments, metaContents } from './html-scan';

/** The detection for a page without platform signals, or for one that could not be read. */
export const UNKNOWN_DETECTION: PlatformDetection = {
  platform: 'html',
  confidence: 'low',
  signals: [],
  theme: null,
  ecommerce: false,
  woocommerce: false,
  seoPlugin: null,
};

type DetectedPlatform = Exclude<Platform, 'html'>;

interface DetectionInput {
  html: string;
  headers: Record<string, string>; // names lower-cased
  facts: PageFacts;
}

// What the signals read. `generators` holds every generator meta: PageFacts keeps one,
// and a WordPress site with WooCommerce has two.
interface Page extends DetectionInput {
  generators: string[];
}

// One soft signal (spec Appendix B), small and named so that it can be recalibrated alone.
interface Signal {
  platform: DetectedPlatform;
  name: string;
  test: (page: Page) => boolean;
}

// The platform signal table, in its order. A signal with alternatives counts once.
const SIGNALS: readonly Signal[] = [
  {
    platform: 'shopify',
    name: 'header powered-by: Shopify',
    test: (page) => headerContains(page, 'powered-by', 'shopify'),
  },
  {
    platform: 'shopify',
    name: 'header x-shopid',
    test: (page) => 'x-shopid' in page.headers,
  },
  {
    platform: 'shopify',
    name: 'Shopify CDN asset',
    test: ({ html }) =>
      html.includes('cdn.shopify.com') || html.includes('/cdn/shop/'),
  },
  {
    platform: 'shopify',
    name: 'inline Shopify object',
    test: ({ html }) => /\bwindow\.Shopify\b|\bShopify\.theme\b/.test(html),
  },
  {
    platform: 'shopify',
    name: 'class or id shopify-section',
    test: ({ html }) => classOrIdContains(html, 'shopify-section'),
  },
  {
    platform: 'webflow',
    name: 'html attribute data-wf-site',
    test: ({ facts }) => 'data-wf-site' in facts.htmlAttrs,
  },
  {
    platform: 'webflow',
    name: 'html attribute data-wf-page',
    test: ({ facts }) => 'data-wf-page' in facts.htmlAttrs,
  },
  {
    platform: 'webflow',
    name: 'generator meta: Webflow',
    test: (page) => generatorContains(page, 'webflow'),
  },
  {
    platform: 'webflow',
    name: 'asset URL on website-files.com',
    // The host inside a URL, not the bare name in text.
    test: ({ html }) => /[./]website-files\.com\//i.test(html),
  },
  {
    platform: 'wordpress',
    name: 'generator meta: WordPress',
    test: (page) => generatorContains(page, 'wordpress'),
  },
  {
    platform: 'wordpress',
    name: 'wp-content or wp-includes path',
    test: ({ html }) =>
      html.includes('/wp-content/') || html.includes('/wp-includes/'),
  },
  {
    platform: 'wordpress',
    name: 'link rel https://api.w.org/',
    test: ({ html }) => /\srel\s*=\s*["']?https:\/\/api\.w\.org\//i.test(html),
  },
  {
    platform: 'nextjs',
    name: 'header x-powered-by: Next.js',
    test: (page) => headerContains(page, 'x-powered-by', 'next.js'),
  },
  {
    platform: 'nextjs',
    name: 'Next.js static asset',
    test: ({ html }) => html.includes('/_next/static/'),
  },
  {
    platform: 'nextjs',
    name: 'inline Next.js data',
    test: ({ html }) =>
      html.includes('__NEXT_DATA__') || html.includes('self.__next_f'),
  },
];

// A tie on the number of signals goes to the platform that comes first here.
const TIE_ORDER: readonly DetectedPlatform[] = [
  'shopify',
  'wordpress',
  'webflow',
  'nextjs',
];

// The Shopify.theme object is a few hundred characters; reading stops well past that.
const MAX_THEME_OBJECT_LENGTH = 4_096;

/**
 * The platform with the most signals (ties in TIE_ORDER): two or more signals give `high`
 * confidence, one `medium`. Without signals, a copy of UNKNOWN_DETECTION. The theme is
 * read only on Shopify; the WooCommerce and SEO plugin flags only on WordPress.
 */
export function detectPlatform(input: DetectionInput): PlatformDetection {
  const page: Page = { ...input, generators: generatorsOf(input) };
  const fired = SIGNALS.filter((signal) => signal.test(page));
  let platform: DetectedPlatform | null = null;
  let signals: string[] = [];
  for (const candidate of TIE_ORDER) {
    const names = fired
      .filter((signal) => signal.platform === candidate)
      .map((signal) => signal.name);
    if (names.length > signals.length) {
      platform = candidate;
      signals = names;
    }
  }
  if (platform === null) return { ...UNKNOWN_DETECTION, signals: [] };
  const woocommerce = platform === 'wordpress' && runsWooCommerce(page);
  return {
    platform,
    confidence: signals.length >= 2 ? 'high' : 'medium',
    signals,
    theme: platform === 'shopify' ? shopifyTheme(input.html) : null,
    ecommerce: platform === 'shopify' || woocommerce,
    woocommerce,
    seoPlugin: platform === 'wordpress' ? seoPlugin(input.html) : null,
  };
}

function generatorsOf({ html, facts }: DetectionInput): string[] {
  const generators = metaContents(html, 'generator');
  return facts.generator === null
    ? generators
    : [facts.generator, ...generators];
}

function headerContains(page: Page, name: string, text: string): boolean {
  const value: string | undefined = page.headers[name];
  return value !== undefined && value.toLowerCase().includes(text);
}

function generatorContains(page: Page, text: string): boolean {
  return page.generators.some((generator) =>
    generator.toLowerCase().includes(text),
  );
}

function classOrIdContains(html: string, text: string): boolean {
  if (!html.includes(text)) return false;
  for (const name of ['class', 'id'] as const) {
    for (const value of attributeValues(html, name)) {
      if (value.includes(text)) return true;
    }
  }
  return false;
}

// WooCommerce: body class `woocommerce` or a generator meta naming it.
function runsWooCommerce(page: Page): boolean {
  return (
    page.facts.bodyClasses.includes('woocommerce') ||
    generatorContains(page, 'woocommerce')
  );
}

// The SEO plugin named in an HTML comment, where Yoast SEO and Rank Math sign their output.
function seoPlugin(html: string): PlatformDetection['seoPlugin'] {
  if (!/yoast seo|rank math/i.test(html)) return null;
  for (const comment of htmlComments(html)) {
    if (/yoast seo/i.test(comment)) return 'yoast';
    if (/rank math/i.test(comment)) return 'rankmath';
  }
  return null;
}

// The theme's `schema_name` (the theme it was built from), else its `name`, read from the
// inline `Shopify.theme = {…}` object.
function shopifyTheme(html: string): string | null {
  const assignment = /\bShopify\.theme\s*=\s*\{/.exec(html);
  if (!assignment) return null;
  const open = assignment.index + assignment[0].length - 1;
  const json = balancedObject(html, open, MAX_THEME_OBJECT_LENGTH);
  if (json === null) return null;
  let theme: unknown;
  try {
    theme = JSON.parse(json);
  } catch {
    return null;
  }
  return textField(theme, 'schema_name') ?? textField(theme, 'name');
}

// The `{…}` that opens at `open`, if it closes within `maxLength` characters. Braces
// inside strings do not count.
function balancedObject(
  text: string,
  open: number,
  maxLength: number,
): string | null {
  const stop = Math.min(text.length, open + maxLength);
  let depth = 0;
  let quote = '';
  for (let i = open; i < stop; i++) {
    const char = text[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return text.slice(open, i + 1);
    }
  }
  return null;
}

function textField(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const field: unknown = (value as Record<string, unknown>)[key];
  return typeof field === 'string' && field.trim() !== '' ? field.trim() : null;
}
