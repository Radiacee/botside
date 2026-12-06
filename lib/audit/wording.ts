import { PLATFORM_MANAGED } from '../data/platform-managed';
import type { CheckId, Platform } from '../ids';

const PLATFORM_NAMES: Record<Platform, string> = {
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
 * `items` as an English list: "a", "a and b", "a, b and c". Past `max` items, the rest are
 * counted instead of listed: "a, b, c and 2 more".
 */
export function listPhrase(items: readonly string[], max = 8): string {
  const shown =
    items.length > max
      ? [...items.slice(0, max), `${items.length - max} more`]
      : items;
  if (shown.length <= 1) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/**
 * A string read from the scanned site, bounded for a summary or detail: white space
 * collapsed, and at most `max` characters, the last of them an ellipsis when it was cut.
 */
export function clip(text: string, max = 80): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  // Never end on the first half of a surrogate pair.
  const cut = collapsed.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut.trimEnd()}…`;
}
