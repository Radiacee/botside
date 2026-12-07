import { PLATFORM_MANAGED } from '../data/platform-managed';
import type { CheckId, Platform } from '../ids';

export const PLATFORM_NAMES: Record<Platform, string> = {
  shopify: 'Shopify',
  wordpress: 'WordPress',
  webflow: 'Webflow',
  nextjs: 'Next.js',
  html: 'HTML',
};

/**
 * The name of `platform` when it takes care of what `checkId` checks (it is listed in
 * `PLATFORM_MANAGED`), for a summary such as "Shopify serves this file"; else null.
 */
export function managingPlatform(
  platform: Platform,
  checkId: CheckId,
): string | null {
  return PLATFORM_MANAGED[platform].some((note) => note.checkId === checkId)
    ? PLATFORM_NAMES[platform]
    : null;
}

/**
 * A string read from the scanned site, bounded for a summary or detail: every run of white
 * space and control characters (Unicode category Cc: the C0 controls, DEL and the C1
 * controls) folded into one space, trimmed, and at most `max` characters, the last of them
 * an ellipsis when it was cut.
 */
export function clip(text: string, max = 80): string {
  const collapsed = text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  // Never end on the first half of a surrogate pair.
  const cut = collapsed.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut.trimEnd()}…`;
}
