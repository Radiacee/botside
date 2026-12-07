import { describe, expect, it } from 'vitest';
import { PRODUCT_FACT_LABELS } from '@/lib/audit/facts';
import { fixesForReport } from '@/lib/fixes/registry';
import { CHECK_IDS, FIX_IDS, PLATFORMS } from '@/lib/ids';
import { PRODUCT_PROPERTY_LABELS } from '@/lib/report/labels';
import { reportSections } from '@/lib/report/sections';
import type { AuditReport, CheckResult } from '@/lib/types';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { hostileReport, makeReport } from '@/test/helpers/report';
import { INJECTION, stringsOf } from '@/test/helpers/trust';
import { explainFacts, type ExplainCheck, type SectionId } from './facts';

// The 13 audited fixture sites of `lib/report/exports.test.ts`.
const SITES = [
  'tidewater',
  'lumen',
  'northlight',
  'fernhill',
  'loopcart',
  'guarded',
  'staging',
  'closed',
  'brightside',
  'streamed',
  'flaky',
  'catchall',
  'hostile',
] as const;

const SECTION_IDS: readonly SectionId[] = [
  'fixList',
  'google',
  'handled',
  'optional',
  'passed',
  'notAssessed',
  'notApplicable',
];

// Every value an ExplainFacts may hold as a string.
const CLOSED_STRINGS = new Set<string>([
  ...CHECK_IDS,
  ...FIX_IDS,
  ...PLATFORMS,
  ...['pass', 'warn', 'fail', 'info', 'na', 'unknown'],
  ...Object.keys(PRODUCT_FACT_LABELS),
  ...['found', 'jsonld-only', 'missing', 'unknown'],
  ...['store', 'site', 'product', 'home', 'other'],
  ...['content-not-read', 'too-few-checks', 'other'],
  ...Object.keys(PRODUCT_PROPERTY_LABELS),
]);

const brief = (checks: readonly CheckResult[]): ExplainCheck[] =>
  checks.map((check) => ({
    id: check.id,
    status: check.status,
    onSampledProductPage: check.page === 'sample-product',
  }));

/** A copy of the default report, changed past the types. */
function tampered(
  edit: (report: Record<string, unknown>) => void,
): AuditReport {
  const report = makeReport();
  edit(report as unknown as Record<string, unknown>);
  return report;
}

describe('explainFacts of the fixture reports', () => {
  const { reportOf } = useFixtureReports(SITES);

  it.each(SITES)(
    '%s: the sections, fixes, score and counts are the report’s',
    async (slug) => {
      const report = await reportOf(slug);
      const facts = explainFacts(report);
      const sections = reportSections(report);
      for (const id of SECTION_IDS) {
        expect(facts.sections[id]).toEqual(brief(sections[id]));
      }
      expect(facts.fixes).toEqual(
        fixesForReport(report).map(({ fix }) => fix.id),
      );
      if (report.score.assessable) {
        expect(facts.score).toMatchObject({
          assessable: true,
          score: report.score.score,
        });
      } else {
        expect(facts.score.assessable).toBe(false);
      }
      expect(facts.assessed).toBe(report.score.assessed);
      expect(facts.total).toBe(report.score.total);
      const json = JSON.stringify(facts);
      expect(json).not.toContain(report.host);
      expect(json).not.toContain('://');
    },
  );

  it.each(SITES)(
    '%s: platformDetected and onSampledProductPage follow the report',
    async (slug) => {
      const report = await reportOf(slug);
      const facts = explainFacts(report);
      expect(facts.platformDetected).toBe(
        report.detection.confidence !== 'low',
      );
      const sampled = new Set(
        report.checks
          .filter((check) => check.page === 'sample-product')
          .map((check) => check.id),
      );
      for (const id of SECTION_IDS) {
        for (const check of facts.sections[id]) {
          expect(check.onSampledProductPage).toBe(sampled.has(check.id));
        }
      }
    },
  );

  it('the tidewater report has checks on a sampled product page', async () => {
    const facts = explainFacts(await reportOf('tidewater'));
    const all = SECTION_IDS.flatMap((id) => facts.sections[id]);
    expect(all.some((check) => check.onSampledProductPage)).toBe(true);
  });
});

describe('explainFacts holds no free string', () => {
  it('twin reports give the same facts', () => {
    const facts = explainFacts(hostileReport(HOSTILE));
    expect(facts).toEqual(explainFacts(hostileReport('plain words')));
    const json = JSON.stringify(facts);
    for (const marker of HOSTILE_MARKERS) expect(json).not.toContain(marker);
  });

  it('every string of the facts of an instruction-shaped report is from a closed list', () => {
    const strings = stringsOf(explainFacts(hostileReport(INJECTION)));
    expect(strings.length).toBeGreaterThan(10);
    for (const { text } of strings) {
      expect(CLOSED_STRINGS.has(text), text).toBe(true);
    }
  });

  it('a platform outside the list reads html', () => {
    const report = tampered((r) => {
      (r.detection as Record<string, unknown>).platform = HOSTILE;
    });
    expect(explainFacts(report).platform).toBe('html');
  });

  it('a status outside the list reads unknown', () => {
    const report = tampered((r) => {
      const checks = r.checks as Record<string, unknown>[];
      const fetch = checks.find((check) => check.id === 'reach.fetch');
      if (fetch === undefined) throw new Error('no reach.fetch');
      fetch.status = HOSTILE;
    });
    const facts = explainFacts(report);
    expect(facts.sections.notAssessed).toContainEqual({
      id: 'reach.fetch',
      status: 'unknown',
      onSampledProductPage: false,
    });
  });

  it('a check whose id is not a check of Botside is left out', () => {
    const report = tampered((r) => {
      const checks = r.checks as Record<string, unknown>[];
      checks.push({ ...checks[0], id: HOSTILE });
    });
    const facts = explainFacts(report);
    const ids = SECTION_IDS.flatMap((id) => facts.sections[id]).map(
      (check) => check.id,
    );
    expect(ids).toHaveLength(CHECK_IDS.length);
    expect(ids).not.toContain(HOSTILE);
  });

  it('a score that is not a number is not assessable', () => {
    const report = tampered((r) => {
      Object.assign(r.score as object, {
        assessable: true,
        score: Number.NaN,
      });
    });
    expect(explainFacts(report).score).toEqual({
      assessable: false,
      reason: 'other',
    });
  });

  it('a score over 100 reads 100', () => {
    const report = tampered((r) => {
      Object.assign(r.score as object, { assessable: true, score: 250 });
    });
    expect(explainFacts(report).score).toMatchObject({
      assessable: true,
      score: 100,
    });
  });

  it('keeps only the missing properties the labels know', () => {
    const report = tampered((r) => {
      (r.fixContext as Record<string, unknown>).product = {
        missingRequired: ['offers.price', HOSTILE, '__proto__'],
        missingRecommended: ['brand', 'constructor', 7],
      };
    });
    const facts = explainFacts(report);
    expect(facts.missingRequired).toEqual(['offers.price']);
    expect(facts.missingRecommended).toEqual(['brand']);
  });

  it('leaves out a product fact with a label or a state it does not know', () => {
    const report = tampered((r) => {
      (r.botView as Record<string, unknown>).facts = [
        { label: 'Product name', state: 'found' },
        { label: HOSTILE, state: 'found' },
        { label: 'Price', state: HOSTILE },
        { label: 'toString', state: 'found' },
      ];
    });
    expect(explainFacts(report).productFacts).toEqual([
      { fact: 'name', state: 'found' },
    ]);
  });

  it('reads a report with missing parts without throwing', () => {
    const report = tampered((r) => {
      delete r.detection;
      delete r.botView;
      delete r.fixContext;
      r.score = null;
      r.checks = HOSTILE;
      r.siteType = HOSTILE;
      r.pageType = HOSTILE;
    });
    const facts = explainFacts(report);
    expect(facts).toMatchObject({
      platform: 'html',
      platformDetected: false,
      siteType: 'site',
      pageType: 'other',
      score: { assessable: false, reason: 'other' },
      assessed: 0,
      total: 0,
      productFacts: [],
      fixes: [],
      missingRequired: [],
      missingRecommended: [],
    });
    for (const id of SECTION_IDS) expect(facts.sections[id]).toEqual([]);
  });
});
