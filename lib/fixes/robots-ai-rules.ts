import { listText } from '../audit/facts';
import type { FixGenerator, Snippet } from '../types';
import { fence, safeJson, safeOrigin, safeUrl } from './escape';
import { instructions } from './instructions';
import { FIX_META, fixMeta } from './meta';
import {
  EVERY_CRAWLER_COMMENT,
  OPTIONAL_OPT_OUT_COMMENT,
  OPT_OUT_COMMENT,
  baselineRobotsTxt,
  optOutGroup,
} from './robots-txt';
import {
  SHOPIFY_ROBOTS_CAVEATS,
  shopifyRobotsTemplate,
} from './shopify-robots';
import {
  TRAINING_TOKENS,
  WEBFLOW_SEO_SETTINGS,
  blockedCrawlers,
  trainingOptOut,
} from './vocabulary';

// The most crawler names a caveat or a step writes out before "and N more".
const MAX_NAMED = 6;

/**
 * Lets AI search crawlers and assistants in by giving them no rule of their own, and keeps
 * the site's training opt-out. `optOut` and `blocked` hold AI_BOTS tokens only, so the
 * Liquid and the PHP depend on the context only through them and its booleans (S1).
 */
export const fix: FixGenerator = {
  id: 'robots-ai-rules',
  generate(ctx) {
    const optOut = trainingOptOut(ctx);
    const blocked = blockedCrawlers(ctx);
    const named = blocked.length > 0 ? listText(blocked, MAX_NAMED) : null;
    const single = blocked.length === 1;
    const sitemap = safeUrl(ctx.sitemapUrl);
    return {
      ...fixMeta('robots-ai-rules'),
      snippets: {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'templates/robots.txt.liquid',
          code: shopifyRobotsTemplate({
            unblockPolicies: ctx.robots.policiesBlocked,
            optOut,
          }),
          caveats: [
            ...SHOPIFY_ROBOTS_CAVEATS,
            ...(named === null
              ? []
              : [
                  `Your current robots.txt blocks ${named}. This template has no such rule; if an app adds one, turn that off in the app.`,
                ]),
            ...(ctx.robots.policiesBlocked
              ? [
                  `This file also leaves out the default /policies/ rule, so it covers the fix "${FIX_META['robots-unblock-policies'].title}" too.`,
                ]
              : []),
          ],
        },
        html: {
          kind: 'code',
          lang: 'txt',
          filename: 'robots.txt',
          code: baselineRobotsTxt({ optOut, sitemap }),
          caveats: [
            'This is a complete file for the root of your site. If your current robots.txt has rules you still need, such as Disallow lines for private areas, copy them into the User-agent: * group.',
            ...blockedFileCaveats(named, single),
          ],
        },
        wordpress: {
          kind: 'code',
          lang: 'php',
          filename: 'botside-robots.php',
          code: wordpressPlugin(optOut),
          caveats: [
            "Add it as a small plugin, or paste everything below the first comment into your theme's functions.php.",
            "WordPress applies this filter only to the robots.txt it generates. A robots.txt file in the site's root folder bypasses it: edit that file instead.",
            // The names replace the general words: appended, they could pass 300 characters.
            `This code does not remove rules that block ${named ?? 'AI search crawlers'}. They come from a robots.txt file, an SEO plugin's robots.txt editor or the "Discourage search engines" setting: remove them there.`,
          ],
        },
        webflow: webflowInstructions(safeOrigin(ctx), named, single, optOut),
        nextjs: {
          kind: 'code',
          lang: 'tsx',
          filename: 'app/robots.ts',
          code: nextRobots(optOut, sitemap),
          caveats: [
            'This replaces app/robots.txt or an existing app/robots.ts. Copy any disallow paths you still need into the first rule.',
            ...blockedFileCaveats(named, single),
          ],
        },
      },
    };
  },
};

// For a complete robots file that replaces the current one. `single`: one crawler is blocked.
function blockedFileCaveats(named: string | null, single: boolean): string[] {
  return named === null
    ? []
    : [
        `Your current file blocks ${named}. ${single ? 'Deleting that group is what lets it in' : 'Deleting those groups is what lets them in'}; this file has none.`,
      ];
}

// A plugin that appends the training opt-out to the robots.txt WordPress generates.
function wordpressPlugin(optOut: readonly string[]): string {
  return [
    '<?php',
    '/**',
    ' * Plugin Name: Botside robots.txt rules',
    ' * Description: Adds an AI training opt-out to the robots.txt that WordPress generates.',
    ' *',
    " * WordPress runs this filter only when no robots.txt file exists in the site's root folder.",
    ' * Rules from a robots.txt file or an SEO plugin are not changed.',
    ' */',
    '',
    "add_filter( 'robots_txt', 'botside_robots_txt', 20, 2 );",
    '',
    'function botside_robots_txt( $output, $public ) {',
    `    // ${OPT_OUT_COMMENT}`,
    `    $training_bots = array(${spaced(quoted(optOut))});`,
    ...(optOut.length > 0
      ? []
      : [`    // For example: array(${spaced(quoted(TRAINING_TOKENS))})`]),
    '    if ( ! $public || empty( $training_bots ) ) {',
    '        return $output;',
    '    }',
    '    $output .= "\\n";',
    '    foreach ( $training_bots as $bot ) {',
    `        $output .= 'User-agent: ' . $bot . "\\n";`,
    '    }',
    '    return $output . "Disallow: /\\n";',
    '}',
    '',
  ].join('\n');
}

function webflowInstructions(
  origin: string,
  named: string | null,
  single: boolean,
  optOut: readonly string[],
): Snippet {
  const remove =
    named === null
      ? 'Delete any group that blocks an AI search crawler or assistant, and add no group that allows one by name'
      : single
        ? `Delete the group that blocks ${named}, and add no group that allows it by name`
        : `Delete the groups that block ${named}, and add no group that allows them by name`;
  const group = optOutGroup(optOut.length > 0 ? optOut : TRAINING_TOKENS);
  return instructions(
    [
      `Open ${WEBFLOW_SEO_SETTINGS}, and find the robots.txt field.`,
      `${remove}: a group that names a crawler replaces the \`User-agent: *\` rules for it.`,
      'To opt out of AI model training, which does not affect AI search, make sure the field has the group below.',
      `Publish the site, then open \`${origin}/robots.txt\` to check the rules.`,
    ],
    [fence(group, 'txt')],
  );
}

function nextRobots(optOut: readonly string[], sitemap: string | null): string {
  return [
    "import type { MetadataRoute } from 'next';",
    '',
    'export default function robots(): MetadataRoute.Robots {',
    '  return {',
    '    rules: [',
    ...EVERY_CRAWLER_COMMENT.map((line) => `      // ${line}`),
    "      { userAgent: '*', allow: '/' },",
    ...(optOut.length > 0
      ? [`      // ${OPT_OUT_COMMENT}`, `      ${optOutRule(optOut)}`]
      : [
          `      // ${OPTIONAL_OPT_OUT_COMMENT}`,
          `      // ${optOutRule(TRAINING_TOKENS)}`,
        ]),
    '    ],',
    ...(sitemap === null ? [] : [`    sitemap: ${safeJson(sitemap)},`]),
    '  };',
    '}',
    '',
  ].join('\n');
}

function optOutRule(tokens: readonly string[]): string {
  return `{ userAgent: [${quoted(tokens)}], disallow: '/' },`;
}

// AI_BOTS tokens hold only letters and hyphens, so single quotes need no escaping.
function quoted(tokens: readonly string[]): string {
  return tokens.map((token) => `'${token}'`).join(', ');
}

// WordPress's spacing inside parentheses: `array( 'a', 'b' )`, but `array()`.
function spaced(list: string): string {
  return list === '' ? '' : ` ${list} `;
}
