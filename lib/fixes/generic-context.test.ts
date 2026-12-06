import { describe, expect, it } from 'vitest';
import { FIX_IDS, PLATFORMS } from '@/lib/ids';
import { FIX_MATRIX } from '@/test/helpers/fix-contract';
import { HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { PLACEHOLDER_ORIGIN } from './escape';
import { genericFixContext } from './generic-context';
import { generateFix } from './registry';

// Sentences that are true only after a scan (fact V22).
const FINDING = /Botside (saw|found|did not detect)|Your current /;

const SNIPPETS = FIX_IDS.flatMap((id) =>
  PLATFORMS.map((platform) => ({
    id,
    platform,
    snippet: generateFix(id, genericFixContext(platform)).snippets[platform],
  })),
);

describe('genericFixContext', () => {
  it('holds no scanned string and no finding', () => {
    expect(genericFixContext('shopify')).toEqual({
      platform: 'shopify',
      origin: PLACEHOLDER_ORIGIN,
      host: 'your-site.example',
      siteName: null,
      theme: null,
      siteType: 'store',
      pageType: 'product',
      woocommerce: false,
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
    });
  });

  it('assumes WooCommerce on WordPress only', () => {
    expect(genericFixContext('wordpress').woocommerce).toBe(true);
    for (const platform of PLATFORMS.filter((p) => p !== 'wordpress')) {
      expect(genericFixContext(platform).woocommerce, platform).toBe(false);
    }
  });

  it('returns a fresh object on each call', () => {
    const first = genericFixContext('html');
    first.robots.blockedSearch.push('GPTBot');
    first.metadata.missing.push('title');
    expect(genericFixContext('html').robots.blockedSearch).toEqual([]);
    expect(genericFixContext('html').metadata.missing).toEqual([]);
    expect(genericFixContext('html')).not.toBe(genericFixContext('html'));
  });

  it('replaces top-level keys with the overrides', () => {
    const context = genericFixContext('nextjs', {
      siteName: 'Example Store',
      robots: {
        hasFile: false,
        blockedSearch: [],
        blockedUser: [],
        blockedTraining: [],
        policiesBlocked: false,
      },
    });
    expect(context.siteName).toBe('Example Store');
    expect(context.robots.hasFile).toBe(false);
    expect(context.platform).toBe('nextjs');
  });

  it.each(SNIPPETS.map((entry) => [entry.id, entry.platform, entry] as const))(
    '%s on %s gives a snippet exactly where the fix matrix has one',
    (id, platform, { snippet }) => {
      if (FIX_MATRIX[id][platform] === null) {
        expect(snippet).toBeUndefined();
        return;
      }
      expect(snippet).toBeDefined();
      expect(snippet?.code.trim()).not.toBe('');
      expect(snippet?.code).not.toContain('undefined');
      for (const marker of HOSTILE_MARKERS) {
        expect(snippet?.code).not.toContain(marker);
      }
    },
  );

  it('states no finding in any line or caveat of any snippet (fact V22)', () => {
    const findings = SNIPPETS.flatMap(({ id, platform, snippet }) =>
      snippet === undefined
        ? []
        : [...snippet.code.split('\n'), ...snippet.caveats]
            .filter((text) => FINDING.test(text))
            .map((text) => `${id} on ${platform}: ${text}`),
    );
    expect(findings).toEqual([]);
  });
});
