import { PLATFORM_NAMES } from '@/lib/audit/wording';
import { AI_BOTS, type AiBot, type BotClass } from '@/lib/data/ai-bots';
import { CHALLENGE_VENDORS } from '@/lib/detect/challenge';
import { REVIEW_VENDORS } from '@/lib/detect/widgets';
import type { Platform } from '@/lib/ids';
import type { FixContext } from '@/lib/types';

// What the scanned arrays of a fix context may contribute to a fix: only names
// from Botside's own lists, matched exactly, never the scanned text (rule S2).

/** The tokens of the AI training crawlers and control tokens, in AI_BOTS order. */
export const TRAINING_TOKENS: readonly string[] = AI_BOTS.filter(
  (bot) => bot.class === 'training' || bot.class === 'control',
).map((bot) => bot.token);

/** The AI bots whose token is in `tokens` exactly, of `classes` (every class when none), in AI_BOTS order. */
export function knownBots(
  tokens: readonly string[],
  ...classes: BotClass[]
): AiBot[] {
  return AI_BOTS.filter(
    (bot) =>
      (classes.length === 0 || classes.includes(bot.class)) &&
      tokens.includes(bot.token),
  );
}

/** The tokens of the blocked AI search crawlers and assistants. */
export function blockedCrawlers(ctx: FixContext): string[] {
  const { blockedSearch, blockedUser } = ctx.robots;
  return knownBots([...blockedSearch, ...blockedUser], 'search', 'user').map(
    (bot) => bot.token,
  );
}

/**
 * The tokens of the blocked training crawlers and control tokens: the site's
 * training opt-out. None when a core search crawler is blocked too, since that
 * site is closed to crawlers, not opting out of training.
 */
export function trainingOptOut(ctx: FixContext): string[] {
  const { blockedSearch, blockedTraining } = ctx.robots;
  if (knownBots(blockedSearch, 'search').some((bot) => bot.core)) return [];
  return knownBots(blockedTraining, 'training', 'control').map(
    (bot) => bot.token,
  );
}

/** The review vendors of `names` that Botside detects, in its own order. */
export function knownVendors(names: readonly string[]): string[] {
  return REVIEW_VENDORS.filter((vendor) => names.includes(vendor));
}

/** `name` when it is a bot-challenge vendor Botside detects; else null. */
export function knownChallengeVendor(name: string | null): string | null {
  return CHALLENGE_VENDORS.find((vendor) => vendor === name) ?? null;
}

/** Where Webflow keeps its SEO settings (robots.txt, sitemap, llms.txt), in one wording for every fix. */
export const WEBFLOW_SEO_SETTINGS = 'Site settings, then SEO';

/** The names of the SEO plugins Botside detects. */
export const SEO_PLUGIN_NAMES: Readonly<
  Record<NonNullable<FixContext['seoPlugin']>, string>
> = {
  yoast: 'Yoast SEO',
  rankmath: 'Rank Math',
};

export function platformName(platform: Platform): string {
  return PLATFORM_NAMES[platform];
}
