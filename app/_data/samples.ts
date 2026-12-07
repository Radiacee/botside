import { cacheLife } from 'next/cache';
import type { Platform } from '@/lib/ids';
import { SAMPLE_SLUGS, type SampleSlug } from '@/lib/pages';
import { catalogView } from '@/lib/report/catalog-view';
import { buildReportView, sampleTabHref } from '@/lib/report/view';
import type { CatalogView, ReportView } from '@/lib/report/view-types';
import { buildSample, type SampleData } from '@/lib/samples/build';
import {
  heroDemoFrom,
  teaserFrom,
  type HeroDemo,
  type SampleTeaser,
} from '@/lib/samples/hero';
import { HERO, SAMPLES, type SampleEntry } from '@/lib/samples/registry';
import { siteUrl } from '@/lib/site';

/** Everything a sample report page shows: plain JSON, so it crosses the cache boundary. */
export interface SamplePage {
  entry: SampleEntry;
  view: ReportView;
  catalog: CatalogView;
}

/**
 * A sample, built once and kept: the engine runs over the bundled fixture files, with no
 * network and no fixture server (`buildSample`). Next.js runs this again at request time for
 * a link-preview bot (fact V7) and when a deployment regenerates a page, so the fixture
 * folders are in every route's file trace (next.config.ts).
 */
async function sampleData(slug: SampleSlug): Promise<SampleData> {
  'use cache';
  cacheLife('max');
  return buildSample(slug);
}

/**
 * A sample report page, on the fixes of `platform` (null: the detected platform's). The
 * view is highlighted here (U5: Shiki reads the clock, so it runs in a cache scope).
 */
export async function samplePage(
  slug: SampleSlug,
  platform: Platform | null,
): Promise<SamplePage> {
  'use cache';
  cacheLife('max');
  const { report, catalog } = await sampleData(slug);
  const view = await buildReportView(report, {
    mode: 'sample',
    platform,
    tabHref: sampleTabHref(slug),
    siteUrl: siteUrl(),
  });
  return {
    entry: SAMPLES[slug],
    view,
    catalog:
      catalog === null
        ? { kind: 'none' }
        : catalogView(catalog, { sort: 'gaps', sortHref: null, csvHref: null }),
  };
}

/** The landing page's hero, from the Shopify sample. */
export async function heroDemo(): Promise<HeroDemo> {
  'use cache';
  cacheLife('max');
  return heroDemoFrom(await sampleData(HERO.slug));
}

/** The landing page's sample cards, in `SAMPLE_SLUGS` order. */
export async function sampleTeasers(): Promise<SampleTeaser[]> {
  'use cache';
  cacheLife('max');
  return Promise.all(
    SAMPLE_SLUGS.map(async (slug) =>
      teaserFrom(SAMPLES[slug], await sampleData(slug)),
    ),
  );
}
