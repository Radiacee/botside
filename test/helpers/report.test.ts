import { describe, expect, it } from 'vitest';
import { CHECK_IDS, type CheckId } from '@/lib/ids';
import { fixesForReport } from '@/lib/fixes/registry';
import { reportSections } from '@/lib/report/sections';
import type { AuditReport, CheckResult } from '@/lib/types';
import { HOSTILE } from './fix-context';
import { hostileReport, makeReport } from './report';

function checkOf(report: AuditReport, id: CheckId): CheckResult {
  const found = report.checks.find((check) => check.id === id);
  if (found === undefined) throw new Error(`The report has no ${id} check`);
  return found;
}

describe('makeReport', () => {
  it('builds a real report of the 18 checks that round-trips through JSON', () => {
    const report = makeReport();

    expect(report.checks.map((check) => check.id)).toEqual([...CHECK_IDS]);
    expect(report.region).toBeNull();
    expect(JSON.parse(JSON.stringify(report))).toStrictEqual(report);
  });

  it('returns equal reports from the unpatched call, each its own', () => {
    const first = makeReport();
    expect(makeReport()).toStrictEqual(first);

    first.checks[0].summary = 'Changed by a test.';
    first.fixContext.robots.blockedSearch.push('GPTBot');
    expect(makeReport()).not.toStrictEqual(first);
    expect(makeReport()).toStrictEqual(makeReport());
  });

  it('merges a check patch over that check and leaves the others alone', () => {
    const plain = makeReport();
    const report = makeReport({
      checks: { 'reach.sitemap': { status: 'warn', fixIds: ['sitemap'] } },
    });

    expect(checkOf(report, 'reach.sitemap')).toStrictEqual({
      ...checkOf(plain, 'reach.sitemap'),
      status: 'warn',
      fixIds: ['sitemap'],
    });
    const others = (r: AuditReport) =>
      r.checks.filter((check) => check.id !== 'reach.sitemap');
    expect(others(report)).toStrictEqual(others(plain));
  });

  it('removes a field the check patch gives as undefined', () => {
    expect(checkOf(makeReport(), 'google.organization').fixIds).toEqual([
      'organization-jsonld',
    ]);

    const report = makeReport({
      checks: { 'google.organization': { status: 'pass', fixIds: undefined } },
    });

    const organization = checkOf(report, 'google.organization');
    expect(organization.status).toBe('pass');
    expect(organization).not.toHaveProperty('fixIds');
    expect(JSON.parse(JSON.stringify(report))).toStrictEqual(report);
  });

  it('merges a fix-context patch key by key, completing a product the context lacks', () => {
    const plain = makeReport().fixContext;
    expect(plain.product).toBeNull();

    const report = makeReport({
      fixContext: {
        platform: 'shopify',
        siteName: null,
        robots: { blockedSearch: ['PerplexityBot'] },
        product: { missingRecommended: ['rating'] },
      },
    });

    expect(report.fixContext).toStrictEqual({
      ...plain,
      platform: 'shopify',
      siteName: null,
      robots: { ...plain.robots, blockedSearch: ['PerplexityBot'] },
      product: { missingRequired: [], missingRecommended: ['rating'] },
    });
  });

  it('runs the checks on the patched snapshot', () => {
    const report = makeReport({
      snapshot: { page: { facts: { robotsDirectives: ['noindex'] } } },
    });

    expect(checkOf(report, 'reach.indexability')).toMatchObject({
      status: 'fail',
      fixIds: ['noindex-removal'],
    });
    expect(report.fixContext.indexability.metaNoindex).toBe(true);
  });

  it('copies the patches, so changing them later changes no report', () => {
    const fixIds: CheckResult['fixIds'] = ['sitemap'];
    const blockedSearch = ['PerplexityBot'];
    const report = makeReport({
      checks: { 'reach.sitemap': { status: 'warn', fixIds } },
      fixContext: { robots: { blockedSearch } },
    });

    fixIds.push('content-signals');
    blockedSearch.push('GPTBot');

    expect(checkOf(report, 'reach.sitemap').fixIds).toEqual(['sitemap']);
    expect(report.fixContext.robots.blockedSearch).toEqual(['PerplexityBot']);
  });
});

describe('hostileReport', () => {
  it('puts the text into every string a scanned site can reach', () => {
    const json = JSON.stringify(hostileReport('X-MARK'));
    expect(json.split('X-MARK').length - 1).toBeGreaterThanOrEqual(60);
    const report = hostileReport();
    for (const check of report.checks) {
      expect(check.summary, check.id).toBe(HOSTILE);
      expect(check.details, check.id).toHaveLength(15);
      for (const detail of check.details ?? []) {
        expect(detail).toEqual({ label: HOSTILE, value: HOSTILE });
      }
    }
    expect(report.botView.excerpt).toBe(HOSTILE);
    expect(report.samplePage).toBe(HOSTILE);
    expect(report.detection.theme).toBe(HOSTILE);
    expect(report.detection.signals).toEqual([HOSTILE]);
    for (const fetch of report.fetches) expect(fetch.url).toBe(HOSTILE);
    expect(report.fixContext.siteName).toBe(HOSTILE);
    expect(report.fixContext.origin).toBe(HOSTILE);
    expect(report.fixContext.robots.blockedSearch).toEqual([HOSTILE]);
    expect(report.fixContext.metadata.missing).toEqual([HOSTILE]);
  });

  it('keeps the address, the time, the ids, the statuses and the numbers', () => {
    const report = hostileReport();
    const plain = makeReport({
      checks: {
        'reach.sitemap': { status: 'warn' },
        'read.raw-text': { status: 'fail' },
        'reach.fetch': { status: 'unknown' },
      },
    });
    expect(URL.parse(report.url)).not.toBeNull();
    expect(report.url).toBe(plain.url);
    expect(report.origin).toBe(plain.origin);
    expect(report.host).toBe(plain.host);
    expect(report.fetchedAt).toBe(plain.fetchedAt);
    expect(report.score).toEqual(plain.score);
    expect(report.checks.map(({ id, status }) => [id, status])).toEqual(
      plain.checks.map(({ id, status }) => [id, status]),
    );
    expect(report.fetches.map(({ id, status }) => [id, status])).toEqual(
      plain.fetches.map(({ id, status }) => [id, status]),
    );
    const { platform, siteType, pageType, seoPlugin } = report.fixContext;
    expect([platform, siteType, pageType, seoPlugin]).toEqual([
      plain.fixContext.platform,
      plain.fixContext.siteType,
      plain.fixContext.pageType,
      plain.fixContext.seoPlugin,
    ]);
  });

  it('gives twin reports with equal statuses, sections and fixes', () => {
    const a = hostileReport('a');
    const b = hostileReport('b');
    const statuses = (report: AuditReport) =>
      report.checks.map((check) => check.status);
    const sections = (report: AuditReport) =>
      Object.values(reportSections(report)).map((list: CheckResult[]) =>
        list.map((check) => check.id),
      );
    const fixIds = (report: AuditReport) =>
      fixesForReport(report).map((fix) => fix.fix.id);
    expect(statuses(a)).toEqual(statuses(b));
    expect(sections(a)).toEqual(sections(b));
    expect(fixIds(a)).toEqual(fixIds(b));
    expect(fixIds(a).length).toBeGreaterThan(0);
  });
});
