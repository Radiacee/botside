import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { runAudit } from '@/lib/audit/run-audit';
import { fixesForReport } from '@/lib/fixes/registry';
import { SAMPLE_SLUGS, type SampleSlug } from '@/lib/pages';
import { reportSections } from '@/lib/report/sections';
import { fetchRowView } from '@/lib/report/view';
import type { AuditReport, CatalogOk } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { buildSample, type SampleData } from './build';
import { SAMPLE_CLOCK, SAMPLES } from './registry';

// "Fixture facts for Milestone 3" in the Milestone 3 plan.
const EXPECTED: Record<
  SampleSlug,
  { platform: string; fixList: string[]; fixes: string[] }
> = {
  'shopify-store': {
    platform: 'shopify',
    fixList: [
      'reach.robots-ai',
      'read.key-facts',
      'read.reviews-visible',
      'read.semantic-html',
    ],
    fixes: [
      'robots-ai-rules',
      'robots-unblock-policies',
      'reviews-server-rendered',
      'semantic-html',
      'product-jsonld',
      'content-signals',
    ],
  },
  'webflow-site': {
    platform: 'webflow',
    fixList: ['read.metadata-in-head'],
    fixes: [
      'meta-open-graph',
      'organization-jsonld',
      'content-signals',
      'agents-files',
    ],
  },
  'wordpress-store': {
    platform: 'wordpress',
    fixList: [],
    fixes: ['product-jsonld', 'content-signals', 'agents-files'],
  },
};
const LUMEN_SUMMARY =
  "Botside read 8 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 1 has a variant without a SKU, 1 has no vendor and 1 has no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";

const built = new Map<SampleSlug, Promise<SampleData>>();
function sample(slug: SampleSlug): Promise<SampleData> {
  let data = built.get(slug);
  if (data === undefined) {
    data = buildSample(slug);
    built.set(slug, data);
  }
  return data;
}

function status(report: AuditReport, id: string) {
  return report.checks.find((check) => check.id === id)?.status;
}

// The report with every request time set to 0: in the fetch log, and only where a check
// quotes one, in its summary ('HTTP 200 in 14 ms') and its 'Time' detail.
function withoutTimes(report: AuditReport): AuditReport {
  return {
    ...report,
    fetches: report.fetches.map((summary) => ({ ...summary, ms: 0 })),
    checks: report.checks.map((check) => ({
      ...check,
      summary: check.summary.replace(/\b\d+ ms\b/g, '0 ms'),
      ...(check.details === undefined
        ? {}
        : {
            details: check.details.map((detail) =>
              detail.label === 'Time' ? { ...detail, value: '0 ms' } : detail,
            ),
          }),
    })),
  };
}

describe('buildSample against the fixture server', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer({
      sites: ['lumen', 'northlight', 'fernhill'],
    });
  });
  afterAll(() => server.close());

  async function throughServer(slug: SampleSlug): Promise<AuditReport> {
    const result = await runAudit(SAMPLES[slug].url, {
      fetch: createFixtureFetch(server),
      selfOrigins: [],
      now: () => new Date(SAMPLE_CLOCK),
    });
    if (!result.ok) throw new Error(`${slug}: ${result.error.code}`);
    return result.report;
  }

  it.each(SAMPLE_SLUGS)(
    'a sample equals an audit through the fixture server (%s)',
    async (slug) => {
      const [{ report }, real] = await Promise.all([
        sample(slug),
        throughServer(slug),
      ]);
      expect(withoutTimes(report)).toEqual(withoutTimes(real));
    },
  );

  it.each(SAMPLE_SLUGS)(
    'labels each fetch row as the fixture server audit does: sent rows take time (%s)',
    async (slug) => {
      const [{ report }, real] = await Promise.all([
        sample(slug),
        throughServer(slug),
      ]);
      report.fetches.forEach((summary, index) => {
        const theirs = real.fetches[index];
        // A row the real fetch never sent has 0 ms by construction; every sent row of the
        // sample must take time, or the report view would call it skipped.
        const sent = !(
          (theirs.code === 'robots-disallowed' ||
            theirs.code === 'budget-exceeded') &&
          theirs.ms === 0
        );
        if (theirs.code === null || sent) {
          expect(summary.ms, `${slug} ${summary.id}`).toBeGreaterThan(0);
        } else {
          expect(summary.ms, `${slug} ${summary.id}`).toBe(0);
        }
        expect(fetchRowView(summary.id, summary).state).toBe(
          fetchRowView(theirs.id, { ...theirs, ms: sent ? 1 : 0 }).state,
        );
      });
    },
  );
});

describe('the samples', () => {
  it.each(SAMPLE_SLUGS)(
    'detects the platform, lists the fixes and offers the fixes of the plan (%s)',
    async (slug) => {
      const { report } = await sample(slug);
      expect(report.detection.platform).toBe(EXPECTED[slug].platform);
      expect(reportSections(report).fixList.map((check) => check.id)).toEqual(
        EXPECTED[slug].fixList,
      );
      expect(fixesForReport(report).map((f) => f.fix.id)).toEqual(
        EXPECTED[slug].fixes,
      );
    },
  );

  it('tells the truth in the blurbs', async () => {
    const lumen = (await sample('shopify-store')).report;
    expect(
      lumen.botView.facts.find((fact) => fact.label === 'Price')?.state,
    ).toBe('jsonld-only');
    expect(status(lumen, 'read.reviews-visible')).toBe('warn');
    expect(status(lumen, 'reach.robots-ai')).toBe('warn');
    const northlight = (await sample('webflow-site')).report;
    expect(reportSections(northlight).fixList.map((c) => c.id)).toEqual([
      'read.metadata-in-head',
    ]);
    const fernhill = (await sample('wordpress-store')).report;
    expect(reportSections(fernhill).fixList).toEqual([]);
    expect(status(fernhill, 'google.product-recommended')).toBe('warn');
  });

  it('samples the lumen product data, and no other', async () => {
    const { catalog } = await sample('shopify-store');
    expect(catalog?.ok).toBe(true);
    const ok = catalog as CatalogOk;
    expect(ok).toMatchObject({
      requestCount: 10,
      detailsRead: 3,
      summary: LUMEN_SUMMARY,
      fetchedAt: SAMPLE_CLOCK,
    });
    expect(
      Object.fromEntries(
        ok.rows.filter((r) => r.gaps.length > 0).map((r) => [r.handle, r.gaps]),
      ),
    ).toEqual({
      'cedar-and-sage-candle': ['missing-barcode'],
      'wick-trimmer': ['thin-description', 'single-image'],
      'candle-care-kit': ['missing-sku'],
      'sea-salt-and-fig-candle': ['missing-product-type'],
      'amber-glow-refill': [
        'thin-description',
        'single-image',
        'missing-vendor',
      ],
    });
    expect(ok.rows.map((r) => r.unknown)).toEqual([
      [],
      [],
      [],
      ...Array.from({ length: 5 }, () => ['missing-barcode']),
    ]);
    expect((await sample('webflow-site')).catalog).toBeNull();
    expect((await sample('wordpress-store')).catalog).toBeNull();
  });

  it('is the same on every build, small, and plain JSON', async () => {
    for (const slug of SAMPLE_SLUGS) {
      const data = await sample(slug);
      expect(await buildSample(slug)).toEqual(data);
      expect(data.report.fetchedAt).toBe(SAMPLE_CLOCK);
      const json = JSON.stringify(data);
      expect(JSON.parse(json)).toEqual(data);
      expect(Buffer.byteLength(json)).toBeLessThan(500 * 1024);
    }
  });

  it('rejects, naming the slug, when the fixture files are not there', async () => {
    await expect(buildSample('shopify-store', '/nonexistent')).rejects.toThrow(
      /shopify-store/,
    );
  });
});
