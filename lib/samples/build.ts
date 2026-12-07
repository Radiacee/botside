import { FIXTURE_SITES } from '../../fixtures/manifest';
import { createOfflineFetch, type OfflineSite } from '../../fixtures/offline';
import { site as lumen } from '../../fixtures/sites/lumen/site';
import { runAudit } from '../audit/run-audit';
import { sampleCatalog } from '../catalog/shopify';
import type { SampleSlug } from '../pages';
import type { AuditReport, CatalogSample } from '../types';
import { SAMPLE_CLOCK, SAMPLES, type SampleEntry } from './registry';

/** What a sample page is built from: the audit's report and, for the Shopify sample, its product data. */
export interface SampleData {
  report: AuditReport;
  catalog: CatalogSample | null;
}

// The sample sites' definitions: northlight and fernhill are static folders without a site.ts.
const DEFINITIONS: Record<SampleEntry['fixture'], OfflineSite['definition']> = {
  lumen,
  northlight: {},
  fernhill: {},
};

/**
 * The three sample sites, answered from `<root>/fixtures/sites/<slug>` (root defaults to the
 * working directory, which is the project's folder under `next build` and `next start`). The
 * folder is a template string, not a `path.join` over the working directory, which the
 * bundler would read as a reference to every site under fixtures/sites: next.config.ts traces
 * the three sample sites' folders. (`fixtures/resolve.ts` takes `path` from
 * `process.getBuiltinModule` for the same reason; a `turbopackIgnore` comment would have to
 * sit on every `path` call to do the same.)
 */
export function sampleSites(root: string = process.cwd()): OfflineSite[] {
  return Object.entries(DEFINITIONS).map(([slug, definition]) => {
    const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
    if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
    return {
      publicOrigin: site.publicOrigin,
      dir: `${root}/fixtures/sites/${slug}`,
      definition,
    };
  });
}

/**
 * A sample: the engine's audit of the sample's URL over the bundled fixture files, at the
 * fixed sample clock, and for the Shopify sample its product data sample. No socket is
 * opened. It rejects, naming the slug, when the audit was refused or its page could not be
 * read: a sample that cannot be built must fail the build rather than show an empty report.
 */
export async function buildSample(
  slug: SampleSlug,
  root?: string,
): Promise<SampleData> {
  const entry = SAMPLES[slug];
  const fetch = createOfflineFetch(sampleSites(root));
  const now = () => new Date(SAMPLE_CLOCK);
  const result = await runAudit(entry.url, { fetch, selfOrigins: [], now });
  if (!result.ok) {
    throw new Error(
      `The sample ${slug} could not be built: ${result.error.code}`,
    );
  }
  const { report } = result;
  const page = report.fetches.find((summary) => summary.id === 'page');
  if (page === undefined || page.status !== 200) {
    throw new Error(
      `The sample ${slug} could not be built: its page answered ${page?.status ?? page?.code ?? 'nothing'}`,
    );
  }
  const catalog =
    entry.fixture === 'lumen'
      ? await sampleCatalog(report.origin, { fetch, now })
      : null;
  return { report, catalog };
}
