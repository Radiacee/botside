import { safeUrl } from './escape';
import { TRAINING_TOKENS } from './vocabulary';

/*
 * robots.txt text built from Botside's constants only (rule S4). The robots fixes never
 * allow a crawler by name: a group that names a crawler replaces the `*` rules for it
 * (RFC 9309 §2.2.1), so AI search crawlers and assistants are let in by having no rule
 * against them. The only named group is the training opt-out.
 */

/** The comment above the rules for every crawler, one line each. */
export const EVERY_CRAWLER_COMMENT: readonly string[] = [
  'Rules for every crawler, AI search crawlers and assistants included.',
  'A group that names one crawler replaces these rules for that crawler,',
  'so keep any rule you still need in this group.',
];

/** The comment above the training opt-out. */
export const OPT_OUT_COMMENT =
  'AI training opt-out. It does not affect AI search.';

/** The comment above a training opt-out that is there to copy. */
export const OPTIONAL_OPT_OUT_COMMENT =
  'Optional: opt out of AI model training. It does not affect AI search.';

/**
 * One group that disallows the whole site for the training tokens among `tokens`, in
 * AI_BOTS order; '' when there are none. Any other token is left out.
 */
export function optOutGroup(tokens: readonly string[]): string {
  const known = TRAINING_TOKENS.filter((token) => tokens.includes(token));
  if (known.length === 0) return '';
  const agents = known.map((token) => `User-agent: ${token}\n`).join('');
  return `${agents}Disallow: /\n`;
}

/**
 * A complete robots.txt: every crawler may read everything, then the training opt-out of
 * `optOut` (or, without one, a commented-out example of it), then the sitemap. The sitemap
 * goes through safeUrl here too, so no caller can put a line into the file.
 */
export function baselineRobotsTxt(input: {
  optOut: readonly string[];
  sitemap: string | null;
}): string {
  const group = optOutGroup(input.optOut);
  const sitemap = safeUrl(input.sitemap);
  const blocks = [
    `${commented(EVERY_CRAWLER_COMMENT.join('\n'))}User-agent: *\nAllow: /\n`,
    group === ''
      ? commented(
          [
            OPTIONAL_OPT_OUT_COMMENT,
            'To use it, delete the "# " in front of the lines below.',
            optOutGroup(TRAINING_TOKENS),
          ].join('\n'),
        )
      : `${commented(OPT_OUT_COMMENT)}${group}`,
    ...(sitemap === null ? [] : [`Sitemap: ${sitemap}\n`]),
  ];
  return blocks.join('\n');
}

// Each line of `text` as a robots.txt comment.
function commented(text: string): string {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => `# ${line}\n`)
    .join('');
}
