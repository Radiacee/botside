import type { Platform } from '../ids';
import type { FixGenerator, Snippet } from '../types';
import { instructions } from './instructions';
import { fixMeta } from './meta';
import { knownChallengeVendor } from './vocabulary';

const UNVERIFIED =
  'Botside is an unverified client, so bot protection challenges it like any unknown script, and verified crawlers may be treated differently. The challenge alone does not show that AI crawlers are blocked.';

// Where bot protection usually sits for a site on each platform; no vendor setting is named.
const WHERE: Record<Platform, string> = {
  shopify: 'a CDN or proxy in front of the store, or an app',
  html: 'your hosting, or a CDN or proxy in front of the site',
  wordpress:
    'your hosting, a CDN or proxy in front of the site, or a security plugin',
  webflow: 'your hosting, or a CDN or proxy in front of the site',
  nextjs:
    "your hosting platform's firewall, or a CDN or proxy in front of the app",
};
const CHOOSE =
  'Decide which you want to let through: AI search crawlers and assistants, AI training crawlers, or neither.';
const ALLOW =
  'Allow the ones you want as verified bots, and do not switch the protection off.';
const RESCAN =
  'A new scan by Botside will still show the challenge, because Botside is not a verified crawler.';

/** How to check what the bot protection that challenged Botside does to AI crawlers. */
export const fix: FixGenerator = {
  id: 'bot-challenge',
  generate(ctx) {
    const vendor = knownChallengeVendor(ctx.challengeVendor);
    const settings = (platform: Platform): string =>
      vendor === null
        ? `Open the settings of your bot protection and look at how verified bots and AI crawlers are treated. It usually sits in ${WHERE[platform]}.`
        : `In ${vendor}'s dashboard, look at how verified bots and AI crawlers are treated. Other protection may sit in ${WHERE[platform]}: check it the same way.`;
    const steps = (platform: Platform): Snippet =>
      instructions([UNVERIFIED, settings(platform), CHOOSE, ALLOW, RESCAN]);
    return {
      ...fixMeta('bot-challenge'),
      snippets: {
        shopify: steps('shopify'),
        html: steps('html'),
        wordpress: steps('wordpress'),
        webflow: steps('webflow'),
        nextjs: steps('nextjs'),
      },
    };
  },
};
