import type { Platform } from '../ids';
import type { FixContext } from '../types';
import { PLACEHOLDER_ORIGIN } from './escape';

/**
 * A FixContext for pages that show a fix without a scan: the tools and the check pages. It
 * holds no scanned string and no finding: no SEO plugin, WooCommerce assumed on WordPress and
 * every list empty, so no snippet says what Botside saw (fact V22). A caller that overrides
 * one of those fields owns the sentence it adds. Overrides replace top-level keys; each call
 * returns a fresh object.
 */
export function genericFixContext(
  platform: Platform,
  overrides: Partial<FixContext> = {},
): FixContext {
  return {
    platform,
    origin: PLACEHOLDER_ORIGIN,
    host: 'your-site.example',
    siteName: null,
    theme: null,
    siteType: 'store',
    pageType: 'product',
    woocommerce: platform === 'wordpress',
    seoPlugin: null,
    sitemapUrl: null,
    robots: {
      hasFile: true,
      blockedSearch: [],
      blockedUser: [],
      blockedTraining: [],
      policiesBlocked: false,
    },
    indexability: { metaNoindex: false, headerNoindex: false },
    product: { missingRequired: [], missingRecommended: [] },
    metadata: { missing: [], inBodyOnly: [] },
    reviews: { vendors: [] },
    appShell: false,
    challengeVendor: null,
    ...overrides,
  };
}
