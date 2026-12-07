import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { fixesForReport } from '@/lib/fixes/registry';
import { CHECK_IDS, type CheckId } from '@/lib/ids';
import type { AuditReport, CheckResult } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { makeReport } from '@/test/helpers/report';
import { knownChecks, reportSections } from './sections';

const ids = (checks: readonly CheckResult[]): CheckId[] =>
  checks.map((check) => check.id);

const FIX_LIST_REPORT = makeReport({
  checks: {
    'reach.sitemap': { status: 'warn' },
    'read.raw-text': { status: 'fail' },
    'read.semantic-html': { status: 'warn' },
    'reach.fetch': { status: 'warn' },
  },
});

// Every check's status is set here, so the sections do not depend on how the default page fares.
const EVERY_RULE_REPORT = makeReport({
  checks: {
    'reach.fetch': { status: 'pass' },
    'reach.robots-ai': { status: 'fail', handledByPlatform: true },
    'reach.indexability': { status: 'unknown' },
    'reach.sitemap': { status: 'warn' },
    'reach.redirects-canonical': { status: 'na' },
    'reach.content-signals': { status: 'info' },
    'read.raw-text': { status: 'fail' },
    'read.key-facts': { status: 'info' },
    'read.reviews-visible': { status: 'unknown' },
    'read.metadata-in-head': { status: 'pass' },
    'read.semantic-html': { status: 'warn' },
    'google.jsonld-valid': { status: 'info' },
    'google.product-listing': { status: 'fail' },
    'google.product-recommended': { status: 'warn', handledByPlatform: true },
    'google.organization': { status: 'pass' },
    'agents.ucp-profile': { status: 'pass', handledByPlatform: true },
    'agents.discovery-files': { status: 'info', handledByPlatform: true },
    'agents.markdown-negotiation': { status: 'na' },
  },
});

const REPORTS: Record<string, AuditReport> = {
  default: makeReport(),
  'fix list': FIX_LIST_REPORT,
  'every rule': EVERY_RULE_REPORT,
  'handled discovery files': makeReport({
    checks: { 'agents.discovery-files': { handledByPlatform: true } },
  }),
  'failed product listing': makeReport({
    checks: { 'google.product-listing': { status: 'fail' } },
  }),
  'nothing assessed': makeReport({
    checks: Object.fromEntries(
      CHECK_IDS.map((id) => [id, { status: 'unknown' }]),
    ),
  }),
};

describe('reportSections', () => {
  it.each(Object.entries(REPORTS))(
    'puts each of the 18 checks in exactly one list (%s)',
    (_, report) => {
      const placed = Object.values(reportSections(report)).flat();

      expect(ids(placed).toSorted()).toEqual([...CHECK_IDS].toSorted());
    },
  );

  it('places each check by the first rule that fits, every list but the fix list in CHECK_IDS order', () => {
    const sections = reportSections(EVERY_RULE_REPORT);

    expect(Object.keys(sections)).toEqual([
      'fixList',
      'google',
      'handled',
      'optional',
      'passed',
      'notAssessed',
      'notApplicable',
    ]);
    expect(ids(sections.fixList)).toEqual([
      'read.raw-text',
      'reach.sitemap',
      'read.semantic-html',
    ]);
    expect(ids(sections.google)).toEqual([
      'google.jsonld-valid',
      'google.product-listing',
      'google.product-recommended',
      'google.organization',
    ]);
    expect(ids(sections.handled)).toEqual([
      'reach.robots-ai',
      'agents.ucp-profile',
      'agents.discovery-files',
    ]);
    expect(ids(sections.optional)).toEqual([
      'reach.content-signals',
      'read.key-facts',
    ]);
    expect(ids(sections.passed)).toEqual([
      'reach.fetch',
      'read.metadata-in-head',
    ]);
    expect(ids(sections.notAssessed)).toEqual([
      'reach.indexability',
      'read.reviews-visible',
    ]);
    expect(ids(sections.notApplicable)).toEqual([
      'reach.redirects-canonical',
      'agents.markdown-negotiation',
    ]);
  });

  it('ranks the fix list by weight, then a failure before a warning, then CHECK_IDS order', () => {
    // reach.fetch and read.raw-text are both critical, and the failure comes first.
    expect(ids(reportSections(FIX_LIST_REPORT).fixList)).toEqual([
      'read.raw-text',
      'reach.fetch',
      'reach.sitemap',
      'read.semantic-html',
    ]);

    const tied = makeReport({
      checks: {
        'read.raw-text': { status: 'warn' },
        'reach.indexability': { status: 'warn' },
        'reach.fetch': { status: 'warn' },
      },
    });
    expect(ids(reportSections(tied).fixList)).toEqual([
      'reach.fetch',
      'reach.indexability',
      'read.raw-text',
    ]);
  });

  it('follows CHECK_IDS order whatever the order of the report', () => {
    const reversed = { checks: EVERY_RULE_REPORT.checks.toReversed() };

    expect(reportSections(reversed)).toEqual(reportSections(EVERY_RULE_REPORT));
  });

  it('puts a handled check outside the Google group in handled, whatever its status', () => {
    const sections = reportSections(REPORTS['handled discovery files']);

    expect(ids(sections.handled)).toEqual(['agents.discovery-files']);
    expect(ids(sections.optional)).not.toContain('agents.discovery-files');
  });

  it('keeps a failed Google check in the Google group, out of the fix list', () => {
    const sections = reportSections(REPORTS['failed product listing']);

    expect(ids(sections.google)).toContain('google.product-listing');
    expect(ids(sections.fixList)).not.toContain('google.product-listing');
  });

  it("holds the report's own checks and changes nothing", () => {
    const report = EVERY_RULE_REPORT;
    const before = structuredClone(report);

    const placed = Object.values(reportSections(report)).flat();

    for (const check of placed) expect(report.checks).toContain(check);
    expect(report).toStrictEqual(before);
  });
});

describe('knownChecks', () => {
  // The golden sites, and the one whose strings are built to break things.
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
  ];
  const { reportOf } = useFixtureReports(SITES);

  /** A copy of the default report whose checks are set field by field, past the types. */
  function changedReport(
    edit: (checks: Record<string, unknown>[]) => void,
  ): AuditReport {
    const report = makeReport();
    edit(report.checks as unknown as Record<string, unknown>[]);
    return report;
  }

  const checkOf = (report: AuditReport, id: CheckId) =>
    knownChecks(report).find((check) => check.id === id);

  it('gives the checks of the default report unchanged', () => {
    const report = makeReport();
    expect(knownChecks(report)).toStrictEqual(report.checks);
  });

  it.each(SITES)(
    'gives the checks of the %s report unchanged',
    async (slug) => {
      const report = await reportOf(slug);
      expect(knownChecks(report)).toStrictEqual(report.checks);
    },
  );

  it('leaves out a check with an unknown id, and a second check with an id already seen', () => {
    const report = changedReport((checks) => {
      checks[0].id = HOSTILE;
      checks.push({ ...structuredClone(checks[1]), summary: 'second' });
    });
    const ids = knownChecks(report).map((check) => check.id);
    expect(ids).toEqual(CHECK_IDS.slice(1));
    expect(checkOf(report, CHECK_IDS[1])?.summary).not.toBe('second');
  });

  it('reads an unknown status as unknown, and takes the title, group, weight and evidence from the definition', () => {
    const report = changedReport((checks) => {
      Object.assign(checks[0], {
        status: HOSTILE,
        title: HOSTILE,
        group: HOSTILE,
        weight: HOSTILE,
        evidence: HOSTILE,
      });
    });
    const id = report.checks[0].id;
    const definition = getCheck(id);
    expect(checkOf(report, id)).toMatchObject({
      status: 'unknown',
      title: definition.title,
      group: definition.group,
      weight: definition.weight,
      evidence: definition.evidence,
    });
  });

  it('keeps only the known fix ids, a known page and a boolean handledByPlatform', () => {
    const report = changedReport((checks) => {
      const sitemap = checks.find((check) => check.id === 'reach.sitemap');
      Object.assign(sitemap ?? {}, {
        fixIds: ['sitemap', HOSTILE],
        page: HOSTILE,
        handledByPlatform: 'yes',
      });
    });
    const sitemap = checkOf(report, 'reach.sitemap');
    expect(sitemap?.fixIds).toEqual(['sitemap']);
    expect(sitemap).not.toHaveProperty('page');
    expect(sitemap).not.toHaveProperty('handledByPlatform');
  });

  it('keeps the summary and the details of the report', () => {
    const report = changedReport((checks) => {
      Object.assign(checks[0], {
        summary: HOSTILE,
        details: [{ label: HOSTILE, value: HOSTILE }],
      });
    });
    expect(checkOf(report, report.checks[0].id)).toMatchObject({
      summary: HOSTILE,
      details: [{ label: HOSTILE, value: HOSTILE }],
    });
  });

  it('reads a summary that is not a string as empty, and leaves out details that are not an array', () => {
    const report = changedReport((checks) => {
      Object.assign(checks[0], { summary: 7, details: HOSTILE });
    });
    const check = checkOf(report, report.checks[0].id);
    expect(check?.summary).toBe('');
    expect(check).not.toHaveProperty('details');
  });

  it('gives no checks when checks is not an array', () => {
    for (const checks of [null, HOSTILE, {}, 7]) {
      expect(
        knownChecks({ checks } as unknown as Pick<AuditReport, 'checks'>),
      ).toEqual([]);
    }
  });

  it('lets reportSections and fixesForReport read a report they cannot read as it is', () => {
    const changed = changedReport((checks) => {
      checks[0].status = HOSTILE;
      const sitemap = checks.find((check) => check.id === 'reach.sitemap');
      Object.assign(sitemap ?? {}, {
        status: 'warn',
        fixIds: ['sitemap', HOSTILE],
      });
    });
    expect(() => reportSections(changed)).toThrow();
    expect(() => fixesForReport(changed)).toThrow();
    const sections = reportSections({ checks: knownChecks(changed) });
    expect(ids(sections.notAssessed)).toContain(changed.checks[0].id);
    const fixes = fixesForReport({ ...changed, checks: knownChecks(changed) });
    expect(fixes.map((fix) => fix.fix.id)).toContain('sitemap');
  });
});
