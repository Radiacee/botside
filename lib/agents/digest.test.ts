import { describe, expect, it } from 'vitest';
import { getCheck } from '../audit/registry';
import { MCP } from '../config';
import { fixesForReport } from '../fixes/registry';
import { platformName } from '../fixes/vocabulary';
import { CHECK_IDS } from '../ids';
import { reportPath } from '../pages';
import { reportSections } from '../report/sections';
import type { AuditReport, ReportSections } from '../types';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { hostileReport, makeReport } from '@/test/helpers/report';
import { INJECTION, stringsOf, withoutUntrusted } from '@/test/helpers/trust';
import { auditDigest } from './digest';
import { UNTRUSTED_NOTICE, auditSiteOutput, type AuditDigest } from './spec';
import { toolText } from './text';

const SITE = 'https://botside.example';
const OPTIONS = { site: SITE, cache: 'miss' } as const;
const PROBE = '{{ 7*7 }}';

// The 13 audited fixture sites of lib/audit/voice.test.ts.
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

const SECTION_NAMES: Readonly<
  Record<keyof ReportSections, AuditDigest['checks'][number]['section']>
> = {
  fixList: 'fix-list',
  google: 'google',
  handled: 'handled',
  optional: 'optional',
  passed: 'passed',
  notAssessed: 'not-assessed',
  notApplicable: 'not-applicable',
};
const WITH_DETAILS = new Set(['fix-list', 'google', 'not-assessed']);

/** Each check's section, as the report page shows it. */
function sectionsOf(report: AuditReport): Map<string, string> {
  const sections = new Map<string, string>();
  for (const [key, checks] of Object.entries(reportSections(report))) {
    for (const check of checks) {
      sections.set(check.id, SECTION_NAMES[key as keyof ReportSections]);
    }
  }
  return sections;
}

function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => [
      key,
      ...keysOf(child),
    ]);
  }
  return [];
}

function outsideUntrusted(digest: AuditDigest): string[] {
  return stringsOf(digest)
    .filter((entry) => !entry.untrusted)
    .map((entry) => entry.text);
}

describe('auditDigest of the fixture reports', () => {
  const fixtures = useFixtureReports(SITES);

  it.each(SITES)(
    '%s: a digest that matches its schema and its report',
    async (slug) => {
      const report = await fixtures.reportOf(slug);
      const d = auditDigest(report, OPTIONS);
      expect(auditSiteOutput.parse(d)).toEqual(d);
      expect(JSON.parse(toolText(d))).toEqual(d);
      expect(Object.keys(d)[0]).toBe('notice');
      expect(d.notice).toBe(UNTRUSTED_NOTICE);
      expect(d.cache).toBe('miss');
      expect(d.url).toBe(report.url);
      expect(d.reportUrl).toBe(SITE + reportPath(report.url));

      const sections = sectionsOf(report);
      expect(d.checks.map((check) => check.id)).toEqual([...CHECK_IDS]);
      for (const check of d.checks) {
        const own = report.checks.find(
          (candidate) => candidate.id === check.id,
        );
        expect(check.status, check.id).toBe(own?.status);
        expect(check.section, check.id).toBe(sections.get(check.id));
        expect(check.title, check.id).toBe(getCheck(check.id).title);
        expect(check.docsUrl, check.id).toBe(`${SITE}/checks/${check.id}`);

        // The details rule.
        const held = own?.details?.length ?? 0;
        const shown = WITH_DETAILS.has(check.section)
          ? Math.min(held, MCP.maxDetailsPerCheck)
          : 0;
        expect(check.untrusted.details, check.id).toHaveLength(shown);
        expect(check.untrusted.detailsOmitted, check.id).toBe(held - shown);
      }

      expect(d.fixes.map((fix) => fix.id)).toEqual(
        fixesForReport(report).map(({ fix }) => fix.id),
      );
      expect(d.score.score).toBe(report.score.score);
      expect(d.score.assessed).toBe(report.score.assessed);
      expect(d.score.total).toBe(report.score.total);
      expect(JSON.stringify(d)).not.toContain('"excerpt"');
      expect(keysOf(d)).not.toContain('excerpt');
      expect(toolText(d).length).toBeLessThan(20_000);
    },
  );

  it('keeps the hostile page out of the digest altogether', async () => {
    const report = await fixtures.reportOf('hostile');
    expect(report.botView.excerpt).toContain(PROBE);
    const text = JSON.stringify(auditDigest(report, OPTIONS));
    for (const marker of HOSTILE_MARKERS) expect(text).not.toContain(marker);
  });

  it('names the sampled product page of tidewater', async () => {
    const d = auditDigest(await fixtures.reportOf('tidewater'), OPTIONS);
    expect(d.page.productChecksOnSampledPage).toBe(true);
    expect(d.untrusted.sampledProductPage).toMatch(
      /^https:\/\/tidewater\.example\//,
    );
  });
});

describe('auditDigest: the trust boundary', () => {
  it('holds no control character from scanned text', () => {
    const d = auditDigest(hostileReport('x\u0000y\u001b[31mz'), OPTIONS);
    const withControls = stringsOf(d).filter((entry) =>
      /\p{Cc}/u.test(entry.text),
    );
    expect(withControls).toEqual([]);
  });

  it.each([
    ['HOSTILE', HOSTILE],
    ['INJECTION', INJECTION],
  ])('keeps scanned text under untrusted (%s)', (_name, text) => {
    const d = auditDigest(hostileReport(text), OPTIONS);
    expect(auditSiteOutput.parse(d)).toEqual(d);

    const strings = stringsOf(d);
    expect(
      strings.filter((entry) => !entry.untrusted && entry.text.includes(PROBE)),
    ).toEqual([]);
    expect(
      strings.filter((entry) => entry.untrusted && entry.text.includes(PROBE))
        .length,
    ).toBeGreaterThanOrEqual(18);
    for (const entry of strings.filter((each) => each.untrusted)) {
      expect(entry.text).not.toMatch(/[\r\n\u2028\u2029]/);
      expect(entry.text.length).toBeLessThanOrEqual(300);
    }

    const block = toolText(d);
    for (const marker of HOSTILE_MARKERS) expect(block).not.toContain(marker);
    expect(block).not.toContain('</untrusted>');
    expect(d.untrusted.sampledProductPage).toBeNull();

    for (const check of d.checks) {
      if (!WITH_DETAILS.has(check.section)) continue;
      expect(check.untrusted.details, check.id).toHaveLength(12);
      expect(check.untrusted.detailsOmitted, check.id).toBe(3);
    }
  });

  it('twin reports differ only under untrusted', () => {
    const first = auditDigest(hostileReport('first words'), OPTIONS);
    const second = auditDigest(hostileReport('second words'), OPTIONS);
    expect(withoutUntrusted(first)).toEqual(withoutUntrusted(second));
    expect(first).not.toEqual(second);
  });

  it('a tampered report cannot name its own titles', () => {
    const report = makeReport();
    const first = report.checks[0];
    const id = first.id;
    Object.assign(first, { title: HOSTILE, status: HOSTILE });
    Object.assign(first.evidence, { scope: HOSTILE });
    Object.assign(report.detection, {
      platform: HOSTILE,
      confidence: HOSTILE,
    });
    report.score = {
      ...report.score,
      assessable: false,
      score: null,
      reason: HOSTILE,
    };
    report.botView.facts = [
      { label: HOSTILE, state: 'found' },
      { label: 'Price', state: 'found' },
      { label: 'Price', state: HOSTILE as 'found' },
    ];

    let d: AuditDigest | undefined;
    expect(() => {
      d = auditDigest(report, OPTIONS);
    }).not.toThrow();
    if (d === undefined) throw new Error('no digest');
    expect(auditSiteOutput.parse(d)).toEqual(d);

    const check = d.checks.find((each) => each.id === id);
    expect(check?.title).toBe(getCheck(id).title);
    expect(check?.evidence.scope).toBe(getCheck(id).evidence.scope);
    expect(check?.status).toBe('unknown');
    expect(check?.section).toBe('not-assessed');
    expect(d.platform).toEqual({
      detected: 'html',
      name: platformName('html'),
      confidence: 'low',
    });
    expect(d.score.notAssessable).toBe('other');
    expect(d.botView.productFacts).toEqual([{ fact: 'price', state: 'found' }]);
    for (const text of outsideUntrusted(d)) {
      for (const marker of HOSTILE_MARKERS) expect(text).not.toContain(marker);
    }
  });

  it('drops details entries a tampered report holds that are not details', () => {
    const report = makeReport({
      checks: { 'reach.fetch': { status: 'fail' } },
    });
    const fetchCheck = report.checks.find((each) => each.id === 'reach.fetch');
    const sitemap = report.checks.find((each) => each.id === 'reach.sitemap');
    if (fetchCheck === undefined || sitemap === undefined) {
      throw new Error('missing check');
    }
    Object.assign(fetchCheck, {
      details: [
        null,
        'a string',
        42,
        [],
        { label: 1, value: 'v' },
        { label: 'only a label' },
        {
          label: 'kept',
          value: 'with a status it cannot have',
          status: HOSTILE,
        },
        { label: 'kept', value: 'with a status', status: 'pass' },
        { label: 'kept', value: 'without a status' },
        { label: 'x'.repeat(500), value: 'line\nbreak', status: null },
      ],
    });
    Object.assign(sitemap, { details: 'not a list' });

    let d: AuditDigest | undefined;
    expect(() => {
      d = auditDigest(report, OPTIONS);
    }).not.toThrow();
    if (d === undefined) throw new Error('no digest');
    expect(auditSiteOutput.parse(d)).toEqual(d);
    expect(JSON.parse(toolText(d))).toEqual(d);

    const check = d.checks.find((each) => each.id === 'reach.fetch');
    expect(check?.section).toBe('fix-list');
    expect(check?.untrusted.details).toEqual([
      { label: 'kept', value: 'with a status it cannot have', status: null },
      { label: 'kept', value: 'with a status', status: 'pass' },
      { label: 'kept', value: 'without a status', status: null },
      { label: `${'x'.repeat(199)}…`, value: 'line break', status: null },
    ]);
    expect(check?.untrusted.detailsOmitted).toBe(0);
    const sitemapDigest = d.checks.find((each) => each.id === 'reach.sitemap');
    expect(sitemapDigest?.untrusted.details).toEqual([]);
    expect(sitemapDigest?.untrusted.detailsOmitted).toBe(0);
  });

  it('gives no scan time for a date it cannot read, and percent-encodes the report address', () => {
    const report = makeReport();
    report.fetchedAt = 'not a date';
    report.url = "https://healthy.example/it's a page";
    const d = auditDigest(report, { site: SITE, cache: 'hit' });
    expect(d.scannedAt).toBeNull();
    expect(d.cache).toBe('hit');
    expect(d.reportUrl).toBe(SITE + reportPath(report.url));
    expect(d.reportUrl).not.toMatch(/[' ]/);
    expect(d.reportUrl).toContain('%27');
  });

  it('gives the scan time as an ISO time', () => {
    const report = makeReport();
    expect(auditDigest(report, OPTIONS).scannedAt).toBe(
      new Date(report.fetchedAt).toISOString(),
    );
  });
});
