import { describe, expect, it } from 'vitest';
import { CHECK_IDS, type CheckId } from '@/lib/ids';
import type { AuditReport, CheckResult } from '@/lib/types';
import { makeReport } from './report';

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
