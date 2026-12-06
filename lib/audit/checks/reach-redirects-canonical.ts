import { THRESHOLDS } from '../../config';
import type { CheckDefinition, Detail } from '../../types';
import { pageReadable } from '../context';
import { countText, listText, parseUrl, unreadablePage } from '../facts';

export const check: CheckDefinition = {
  id: 'reach.redirects-canonical',
  group: 'reach',
  title: 'HTTPS, short redirects, sane canonical',
  evidence: {
    level: 'strong',
    scope:
      'Crawlers follow redirects and canonicals to choose which URL to keep',
    sourceIds: [],
  },
  weight: 'medium',
  fixIds: [],
  run: (s) => {
    const { page } = s;
    if (!pageReadable(page)) {
      return unreadablePage(s, 'its redirects and canonical URL');
    }
    const { finalUrl, redirects } = page.result;
    const { canonical } = page.facts;
    const details: Detail[] = [
      { label: 'Final URL', value: finalUrl },
      { label: 'Redirects', value: String(redirects.length) },
      { label: 'Canonical URL', value: canonical ?? 'not set' },
    ];
    if (!/^https:/i.test(finalUrl)) {
      return {
        status: 'fail',
        summary: `This page ends up at ${finalUrl}, an address without HTTPS, so crawlers and visitors reach it over an unencrypted connection.`,
        details,
      };
    }
    const longChain = redirects.length > THRESHOLDS.maxRedirectsOk;
    const otherCanonical = canonical !== null && !samePage(canonical, finalUrl);
    if (longChain || otherCanonical) {
      const problems = [
        ...(longChain
          ? [`is reached through ${countText(redirects.length, 'redirect')}`]
          : []),
        ...(otherCanonical
          ? [`names a different URL as its canonical (${canonical})`]
          : []),
      ];
      const effects = [
        ...(longChain ? ['spend extra requests on the way'] : []),
        ...(otherCanonical ? ['may keep that URL instead of this one'] : []),
      ];
      return {
        status: 'warn',
        summary: `This page ${listText(problems)}, so crawlers ${listText(effects)}.`,
        details,
      };
    }
    const reached =
      redirects.length === 0
        ? 'without redirects'
        : `after ${countText(redirects.length, 'redirect')}`;
    return {
      status: 'pass',
      summary:
        canonical === null
          ? `This page is served over HTTPS ${reached} and has no canonical tag.`
          : `This page is served over HTTPS ${reached}, and its canonical tag names the page itself.`,
      details,
    };
  },
};

/**
 * Whether two URLs name the same page: the same origin and path, ignoring a trailing slash,
 * the query, the fragment and the letter case of percent escapes. A URL that does not parse
 * names no page we can compare, so it is not reported as different.
 */
function samePage(a: string, b: string): boolean {
  const keyA = pageKey(a);
  const keyB = pageKey(b);
  return keyA === null || keyB === null || keyA === keyB;
}

function pageKey(url: string): string | null {
  const parsed = parseUrl(url);
  if (parsed === null) return null;
  const path = parsed.pathname
    .replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase())
    .replace(/\/$/, '');
  return `${parsed.origin}${path}`;
}
