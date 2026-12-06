import { PLATFORM_MANAGED } from '../data/platform-managed';
import type { Platform } from '../ids';
import type { FixGenerator, Snippet } from '../types';
import { safeOrigin } from './escape';
import { instructions } from './instructions';
import { fixMeta } from './meta';
import { WEBFLOW_SEO_SETTINGS } from './vocabulary';

const SHOPIFY_NOTE =
  PLATFORM_MANAGED.shopify.find((note) => note.checkId === 'reach.sitemap')
    ?.note ?? '';

// How each platform comes to publish a sitemap.
const PUBLISH: Record<Platform, string> = {
  shopify: `${SHOPIFY_NOTE} It is at \`/sitemap.xml\`, so you do not write one yourself.`,
  html: 'Write a `sitemap.xml` by hand or with your site generator, and publish it at the root of your site.',
  wordpress:
    'WordPress serves a sitemap at `/wp-sitemap.xml` itself, and an SEO plugin may replace it with its own: use the one your site serves.',
  webflow: `Open ${WEBFLOW_SEO_SETTINGS}, and turn on the generated sitemap.`,
  nextjs:
    'Add `app/sitemap.ts`, which returns your URLs. Read `node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/sitemap.md` first.',
};
const CONTENTS =
  'Check that the sitemap lists the pages you want crawled, with a last-modified date for each.';
const RESCAN = 'Scan the page with Botside again.';

/** How to publish a sitemap and name it in robots.txt. */
export const fix: FixGenerator = {
  id: 'sitemap',
  generate(ctx) {
    const line = `\`Sitemap: ${safeOrigin(ctx)}/sitemap.xml\``;
    const named = `Name it in your robots.txt with a line such as ${line}, with your sitemap's real address in it.`;
    const steps = (platform: Platform, robots = named): Snippet =>
      instructions([PUBLISH[platform], CONTENTS, robots, RESCAN]);
    return {
      ...fixMeta('sitemap'),
      snippets: {
        shopify: steps(
          'shopify',
          `Check that your robots.txt has the line ${line}. The default groups loop of \`templates/robots.txt.liquid\` prints it, so if your theme has a custom template, check that it still has that loop.`,
        ),
        html: steps('html'),
        wordpress: steps('wordpress'),
        webflow: steps('webflow'),
        nextjs: steps('nextjs'),
      },
    };
  },
};
