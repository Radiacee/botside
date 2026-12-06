import type { FixGenerator, Snippet } from '../types';
import { FIX_META, fixMeta } from './meta';
import {
  SHOPIFY_ROBOTS_CAVEATS,
  shopifyRobotsTemplate,
} from './shopify-robots';
import { blockedCrawlers, trainingOptOut } from './vocabulary';

const REMOVE_RULE =
  'Delete the rule that blocks your policy pages, such as `Disallow: /policies/`, or narrow it so that it no longer covers them.';

/**
 * Lets crawlers read the policy pages. On Shopify it is the template robots-ai-rules gives
 * whenever the default policies rule is in place, so one file serves both fixes.
 */
export const fix: FixGenerator = {
  id: 'robots-unblock-policies',
  generate(ctx) {
    const optOut = trainingOptOut(ctx);
    // robots-ai-rules has work to do: crawlers to let in, or an opt-out to keep.
    const aiRulesToo = blockedCrawlers(ctx).length > 0 || optOut.length > 0;
    return {
      ...fixMeta('robots-unblock-policies'),
      snippets: {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'templates/robots.txt.liquid',
          code: shopifyRobotsTemplate({ unblockPolicies: true, optOut }),
          caveats: [
            ...SHOPIFY_ROBOTS_CAVEATS,
            'Shopify blocks /policies/ by default. This template prints every default rule except that one.',
            ...(aiRulesToo
              ? [
                  `This file also has no rule against AI search crawlers, so it covers the fix "${FIX_META['robots-ai-rules'].title}" too.`,
                ]
              : []),
          ],
        },
        html: instructions(
          'Open the robots.txt file at the root of your site.',
          REMOVE_RULE,
          'Publish the file, then scan the product page with Botside again.',
        ),
        wordpress: instructions(
          "Open your robots.txt rules: the robots.txt file in the site's root folder, or the robots.txt editor of your SEO plugin.",
          REMOVE_RULE,
          'Save the change, then scan the product page with Botside again.',
        ),
        webflow: instructions(
          'Open Site settings, then SEO, and find the robots.txt field.',
          REMOVE_RULE,
          'Publish the site, then scan the product page with Botside again.',
        ),
        nextjs: instructions(
          'Open `app/robots.ts` or `app/robots.txt` in your project.',
          "Delete the rule that blocks your policy pages, such as `Disallow: /policies/` in app/robots.txt or `disallow: '/policies/'` in app/robots.ts, or narrow it so that it no longer covers them.",
          'Deploy the change, then scan the product page with Botside again.',
        ),
      },
    };
  },
};

function instructions(...steps: string[]): Snippet {
  return {
    kind: 'instructions',
    lang: 'md',
    code: steps.map((step, index) => `${index + 1}. ${step}\n`).join(''),
    caveats: [],
  };
}
