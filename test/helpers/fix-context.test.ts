import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { runAudit } from '@/lib/audit/run-audit';
import { PLACEHOLDER_ORIGIN, safeOrigin, safeUrl } from '@/lib/fixes/escape';
import {
  knownBots,
  knownChallengeVendor,
  knownVendors,
} from '@/lib/fixes/vocabulary';
import type { FixContext, SafeFetch } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  HOSTILE,
  blankContext,
  hostileContext,
  makeFixContext,
  plainContext,
} from './fix-context';
import { createFixtureFetch } from './fixture-fetch';

const MARKER = '{{ 7*7 }}';
const SITES = Object.keys(
  FIXTURE_CONTEXTS,
) as (keyof typeof FIXTURE_CONTEXTS)[];

function markers(ctx: FixContext): number {
  return JSON.stringify(ctx).split(MARKER).length - 1;
}

describe('makeFixContext', () => {
  it('describes a healthy plain-HTML site by default', () => {
    expect(makeFixContext()).toStrictEqual({
      platform: 'html',
      origin: 'https://healthy.example',
      host: 'healthy.example',
      siteName: 'Healthy Example',
      theme: null,
      siteType: 'site',
      pageType: 'home',
      woocommerce: false,
      seoPlugin: null,
      sitemapUrl: 'https://healthy.example/sitemap.xml',
      robots: {
        hasFile: true,
        blockedSearch: [],
        blockedUser: [],
        blockedTraining: [],
        policiesBlocked: false,
      },
      indexability: { metaNoindex: false, headerNoindex: false },
      product: null,
      metadata: { missing: [], inBodyOnly: [] },
      reviews: { vendors: [] },
      appShell: false,
      challengeVendor: null,
    });
  });

  it('returns a fresh object on each call, sharing nothing with its overrides', () => {
    const vendors = ['Yotpo'];
    const first = makeFixContext({ reviews: { vendors } });
    first.robots.blockedSearch.push('GPTBot');
    vendors.push('Loox');

    expect(makeFixContext()).not.toBe(makeFixContext());
    expect(makeFixContext().robots.blockedSearch).toEqual([]);
    expect(first.reviews.vendors).toEqual(['Yotpo']);
  });

  it('merges objects key by key, while arrays and null replace', () => {
    const ctx = makeFixContext({
      siteName: null,
      robots: { blockedSearch: ['GPTBot'] },
      product: { missingRecommended: ['rating'] },
    });

    expect(ctx.siteName).toBeNull();
    expect(ctx.robots).toEqual({
      hasFile: true,
      blockedSearch: ['GPTBot'],
      blockedUser: [],
      blockedTraining: [],
      policiesBlocked: false,
    });
    expect(ctx.product).toEqual({
      missingRequired: [],
      missingRecommended: ['rating'],
    });
    expect(makeFixContext({ product: null }).product).toBeNull();
  });
});

describe('FIXTURE_CONTEXTS', () => {
  let server: FixtureServer;
  let fetch: SafeFetch;

  beforeAll(async () => {
    server = await startFixtureServer({ sites: [...SITES] });
    fetch = createFixtureFetch(server);
  });
  afterAll(() => server.close());

  it('holds the robots facts of the Lumen fixture', () => {
    expect(FIXTURE_CONTEXTS.lumen.robots.blockedTraining).toEqual([
      'GPTBot',
      'ClaudeBot',
    ]);
  });

  it('cannot be changed by a test', () => {
    expect(Object.isFrozen(FIXTURE_CONTEXTS.lumen.robots.blockedTraining)).toBe(
      true,
    );
    expect(Object.isFrozen(FIXTURE_CONTEXTS.tidewater.product)).toBe(true);
  });

  it.each(SITES)(
    'equals the fix context the engine builds for %s',
    async (slug) => {
      const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
      if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
      const result = await runAudit(`${site.publicOrigin}${site.entryPath}`, {
        fetch,
        selfOrigins: ['https://botside.example'],
      });
      if (!result.ok) throw new Error(`${slug}: ${result.error.code}`);

      expect(result.report.fixContext).toEqual(FIXTURE_CONTEXTS[slug]);
    },
  );
});

describe('hostileContext, blankContext and plainContext', () => {
  it('put HOSTILE in every string and every string array', () => {
    expect(markers(hostileContext())).toBe(12);
    expect(hostileContext().origin).toBe(HOSTILE);
    expect(hostileContext().robots.blockedUser).toEqual([HOSTILE]);
  });

  it('empty every nullable string and every string array', () => {
    const blank = blankContext();

    expect(markers(blank)).toBe(0);
    expect(blank.origin).toBe(PLACEHOLDER_ORIGIN);
    expect(blank.host).toBe('your-site.example');
    expect([
      blank.siteName,
      blank.theme,
      blank.sitemapUrl,
      blank.challengeVendor,
    ]).toEqual([null, null, null, null]);
    expect(blank.robots.blockedSearch).toEqual([]);
    expect(blank.metadata).toEqual({ missing: [], inBodyOnly: [] });
  });

  it('put plain values that escape.ts and vocabulary.ts keep in every string, and known names in the arrays', () => {
    const plain = plainContext();

    expect(safeOrigin(plain)).toBe('https://other-shop.example');
    expect(plain.host).toBe('other-shop.example');
    expect([plain.siteName, plain.theme]).toEqual([
      'Other Shop',
      'Other Theme',
    ]);
    expect(safeUrl(plain.sitemapUrl)).toBe(
      'https://other-shop.example/sitemap.xml',
    );
    expect(knownChallengeVendor(plain.challengeVendor)).toBe('Cloudflare');
    expect(knownVendors(plain.reviews.vendors)).toEqual(['Judge.me']);
    expect(plainContext(FIXTURE_CONTEXTS.lumen).product).toEqual({
      missingRequired: ['image'],
      missingRecommended: ['rating'],
    });
    expect(plain.metadata).toEqual({
      missing: ['og:image'],
      inBodyOnly: ['description'],
    });
    // Which AI_BOTS tokens a crawler list names may change a snippet (S1), so none is named.
    expect(plain.robots.blockedSearch).toEqual(['Nutch']);
    expect(knownBots(plain.robots.blockedTraining)).toEqual([]);
  });

  it('keep every boolean and enum of the base, and whether it has a product', () => {
    const base = FIXTURE_CONTEXTS.lumen;
    const keep = ({
      platform,
      siteType,
      pageType,
      woocommerce,
      seoPlugin,
      appShell,
      robots,
      indexability,
    }: FixContext) => ({
      platform,
      siteType,
      pageType,
      woocommerce,
      seoPlugin,
      appShell,
      hasFile: robots.hasFile,
      policiesBlocked: robots.policiesBlocked,
      indexability,
    });

    for (const variant of [
      hostileContext(base),
      blankContext(base),
      plainContext(base),
    ]) {
      expect(keep(variant)).toEqual(keep(base));
    }
    expect(hostileContext(base).product).toEqual({
      missingRequired: [HOSTILE],
      missingRecommended: [HOSTILE],
    });
    expect(blankContext(base).product).toEqual({
      missingRequired: [],
      missingRecommended: [],
    });
    expect(markers(hostileContext(base))).toBe(14);
  });

  it('return a fresh object on each call', () => {
    const first = hostileContext();
    first.reviews.vendors.push('Yotpo');

    expect(hostileContext()).not.toBe(hostileContext());
    expect(hostileContext().reviews.vendors).toEqual([HOSTILE]);
    expect(blankContext().reviews.vendors).toEqual([]);
    expect(plainContext()).not.toBe(plainContext());
  });
});
