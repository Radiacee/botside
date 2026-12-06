import type { Platform } from '../ids';
import type { FixContext, FixGenerator, Snippet } from '../types';
import { instructions } from './instructions';
import { fixMeta } from './meta';

const META_TAG = '`<meta name="robots" content="noindex">`';
const HEADER = '`X-Robots-Tag: noindex`';
const LAST =
  'Keep the rule on pages you mean to hide. Then scan the page with Botside again.';

// Where each platform keeps the meta tag and the header. Only the places the plan's sources
// name; a platform without one gets only the shared step.
const META_PLACES: Record<Platform, readonly string[]> = {
  shopify: [
    "In your theme's code, search `layout/theme.liquid` for `noindex` to find where the tag is printed.",
  ],
  html: [
    "Look for the tag in the page's source, or in the template that prints the page's head.",
  ],
  wordpress: [
    'Under Settings, Reading, untick "Discourage search engines from indexing this site", and save.',
  ],
  webflow: [
    "Look at the indexing options in your site's SEO settings and in this page's SEO settings.",
  ],
  nextjs: [
    'Look for `robots` in a `metadata` export or in `generateMetadata`, in the page or in a layout above it.',
  ],
};
const HEADER_PLACES: Record<Platform, readonly string[]> = {
  shopify: [],
  html: [],
  wordpress: [],
  webflow: [],
  nextjs: [
    'Look for an `X-Robots-Tag` header in the `headers` of `next.config.ts`.',
  ],
};
const SEO_PLUGIN =
  "Then check your SEO plugin's indexing setting for this page, which can add the rule on its own.";

/** How to drop the noindex rule the scan found: the meta tag, the header, or either when it named neither. */
export const fix: FixGenerator = {
  id: 'noindex-removal',
  generate(ctx) {
    return {
      ...fixMeta('noindex-removal'),
      snippets: {
        shopify: steps('shopify', ctx),
        html: steps('html', ctx),
        wordpress: steps('wordpress', ctx),
        webflow: steps('webflow', ctx),
        nextjs: steps('nextjs', ctx),
      },
    };
  },
};

function steps(platform: Platform, ctx: FixContext): Snippet {
  const { metaNoindex, headerNoindex } = ctx.indexability;
  const either = !metaNoindex && !headerNoindex;
  const meta = either || metaNoindex;
  const header = either || headerNoindex;
  const metaPlaces = [...META_PLACES[platform]];
  if (platform === 'wordpress' && ctx.seoPlugin !== null) {
    metaPlaces.push(SEO_PLUGIN);
  }
  return instructions([
    ...(either
      ? [
          "The rule can be in either of two places, or both: a robots meta tag in the page's head, or a response header that the server sends with the page.",
        ]
      : []),
    ...(meta
      ? [
          either
            ? `If the page's head has ${META_TAG}, remove \`noindex\` from it, or remove the whole tag.`
            : `The page's head has a robots meta tag such as ${META_TAG}: remove \`noindex\` from it, or remove the whole tag.`,
          ...metaPlaces,
        ]
      : []),
    ...(header
      ? [
          either
            ? `If the server sends ${HEADER} with the page, remove it in your server, CDN or hosting configuration.`
            : `The server sends ${HEADER} with the page: remove it in your server, CDN or hosting configuration.`,
          ...HEADER_PLACES[platform],
        ]
      : []),
    LAST,
  ]);
}
