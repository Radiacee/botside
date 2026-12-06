import { Liquid } from 'liquidjs';
import { parseRobots } from '@/lib/parse/robots';

// One engine for every render. strictFilters makes a filter liquidjs does not
// know an error, so a Liquid snippet cannot hide a typo behind empty output.
const engine = new Liquid({ strictFilters: true });

// Shopify's image_url (not part of liquidjs): a CDN URL that starts with `//`.
// Shopify refuses the filter without a size; the stub wants the width.
engine.registerFilter('image_url', (image: unknown, ...args: unknown[]) => {
  const src =
    typeof image === 'string'
      ? image
      : (image as { src?: unknown } | null)?.src;
  const width = args.find(
    (arg): arg is [string, unknown] => Array.isArray(arg) && arg[0] === 'width',
  )?.[1];
  if (typeof src !== 'string' || width === undefined) {
    throw new Error('image_url needs an image and a width');
  }
  return `//cdn.shop.example/${src}?width=${String(width)}`;
});

export function renderLiquid(
  source: string,
  data: Record<string, unknown>,
): string {
  return engine.parseAndRenderSync(source, data);
}

/**
 * Shopify's `robots` object for a robots.txt (D1): one group per parsed group
 * and user agent. Its user agent, each rule and its sitemap are objects with a
 * `directive` and a `value` that print as `<directive>: <value>` and a newline.
 * The file's first sitemap goes to its first `*` group; every other group has
 * the sitemap `''`.
 */
export function robotsDrops(robotsTxt: string): { default_groups: unknown[] } {
  const file = parseRobots(robotsTxt);
  let sitemap: string | undefined = file.sitemaps[0];
  const default_groups = file.groups.flatMap((group) =>
    group.userAgents.map((agent) => {
      const own = agent === '*' ? sitemap : undefined;
      if (own !== undefined) sitemap = undefined;
      return {
        user_agent: directive('User-agent', agent),
        rules: group.rules.map((rule) =>
          directive(rule.type === 'allow' ? 'Allow' : 'Disallow', rule.path),
        ),
        sitemap: own === undefined ? '' : directive('Sitemap', own),
      };
    }),
  );
  return { default_groups };
}

/**
 * A product drop as a Shopify theme sees it: two variants with prices in
 * hundredths, a featured image and both review metafields (rated 4.8 out of
 * 5 from 23 ratings). Overrides replace top-level keys.
 */
export function productDrop(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 7_301_234_567_890,
    title: 'Amber Glow Candle',
    url: '/products/amber-glow-candle',
    description:
      '<p>A hand-poured soy candle with notes of <strong>amber</strong> and cedar.</p>',
    vendor: 'Lumen Candle Co.',
    featured_image: {
      src: 'files/amber-glow-candle.jpg',
      alt: 'Amber Glow Candle',
      width: 1600,
      height: 1600,
    },
    has_only_default_variant: false,
    variants: [
      {
        id: 42_101_234_567_001,
        title: '8 oz',
        sku: 'AGC-8',
        barcode: '0860000000017',
        price: 2800,
        available: true,
      },
      {
        id: 42_101_234_567_002,
        title: '16 oz',
        sku: 'AGC-16',
        barcode: '0860000000024',
        price: 4200,
        available: false,
      },
    ],
    metafields: {
      reviews: {
        rating: { value: { rating: 4.8, scale_min: 1, scale_max: 5 } },
        rating_count: { value: 23 },
      },
    },
    ...overrides,
  };
}

function directive(name: string, value: string) {
  return { directive: name, value, toString: () => `${name}: ${value}\n` };
}
