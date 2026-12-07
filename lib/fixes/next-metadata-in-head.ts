import { AI_BOTS } from '../data/ai-bots';
import type { FixGenerator, Snippet } from '../types';
import { fixMeta } from './meta';

/**
 * The source of Next.js 16.5's built-in htmlLimitedBots pattern, copied from
 * node_modules/next/dist/shared/lib/router/utils/html-bots.js (compiled there
 * with the i flag). Its test fails when an upgrade changes it.
 */
export const NEXT_DEFAULT_HTML_LIMITED_BOTS = String.raw`[\w-]-Google|Google-[\w-]|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight`;

const BUILT_IN = new RegExp(NEXT_DEFAULT_HTML_LIMITED_BOTS, 'i');

// The AI crawlers Next.js would otherwise send streamed metadata: not control
// tokens, not Googlebot (Next.js treats it as a crawler that runs JavaScript
// and reads streamed metadata), and not already on the built-in list.
const AI_CRAWLERS = AI_BOTS.filter(
  (bot) =>
    bot.class !== 'control' &&
    bot.token !== 'Googlebot' &&
    !BUILT_IN.test(bot.token),
).map((bot) => bot.token);

/** The pattern the fix prints: the AI crawlers, then Next.js's built-in list. */
export const HTML_LIMITED_BOTS_PATTERN = [
  ...AI_CRAWLERS,
  NEXT_DEFAULT_HTML_LIMITED_BOTS,
].join('|');

const NEXTJS_CODE = `import type { NextConfig } from 'next';

// Next.js streams metadata into <body> for user agents that are not on this
// list. Setting htmlLimitedBots replaces the built-in list, so the built-in
// entries (as of Next.js 16.5) follow the AI crawlers.
const nextConfig: NextConfig = {
  htmlLimitedBots:
    /${HTML_LIMITED_BOTS_PATTERN}/,
};

export default nextConfig;
`;

// A fresh object on every call, so no caller can change another's snippet.
function nextjs(): Snippet {
  return {
    kind: 'code',
    lang: 'tsx',
    filename: 'next.config.ts',
    code: NEXTJS_CODE,
    caveats: [
      'An existing next.config.ts only needs the htmlLimitedBots property added to its config object.',
      'The built-in list changes between Next.js versions: after an upgrade, compare the end of this pattern with node_modules/next/dist/shared/lib/router/utils/html-bots.js.',
      'Setting htmlLimitedBots: /.*/ instead turns streaming metadata off for every visitor, and Next.js documents that overriding the list can lead to longer response times.',
    ],
  };
}

export const fix: FixGenerator = {
  id: 'next-metadata-in-head',
  generate: () => ({
    ...fixMeta('next-metadata-in-head'),
    snippets: { nextjs: nextjs() },
  }),
};
