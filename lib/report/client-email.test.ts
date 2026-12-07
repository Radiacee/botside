import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { scoreChecks } from '@/lib/audit/score';
import { siteUrl } from '@/lib/site';
import type { AuditReport } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { makeReport } from '@/test/helpers/report';
import { clientEmail } from './client-email';
import { reportSections } from './sections';

const SITE = 'https://botside.example';

// The words of rule S8 that Botside's copy never uses.
const BANNED =
  /boost|skyrocket|supercharge|dominate|unlock|guarantee|rank higher|more traffic|more sales|10x|game-changing/i;

function fiveFixes(): AuditReport {
  return makeReport({
    checks: {
      'reach.fetch': { status: 'fail' },
      'reach.robots-ai': { status: 'warn' },
      'reach.sitemap': { status: 'fail' },
      'read.raw-text': { status: 'warn' },
      'read.semantic-html': { status: 'warn' },
    },
  });
}

describe('clientEmail', () => {
  it('names the host in a one-line subject', () => {
    const { subject } = clientEmail(makeReport(), { siteUrl: SITE });

    expect(subject).toBe('What AI crawlers receive from healthy.example');
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject.length).toBeLessThanOrEqual(100);
  });

  it('says "your site" for a host that is template code', () => {
    const report = structuredClone(makeReport());
    report.origin = 'https://{{7*7}}.example';
    report.host = '{{7*7}}.example';

    const { subject, body } = clientEmail(report, { siteUrl: SITE });

    expect(subject).toBe('What AI crawlers receive from your site');
    expect(body).toContain('I ran your site through Botside');
    expect(`${subject}\n${body}`).not.toContain('{{');
  });

  it('lists the first three checks of the fix list by their registry titles', () => {
    const report = fiveFixes();
    const fixList = reportSections(report).fixList;
    expect(fixList).toHaveLength(5);

    const { body } = clientEmail(report, { siteUrl: SITE });

    const items = fixList
      .slice(0, 3)
      .map(
        (check) =>
          `- ${getCheck(check.id).title}: ${check.status === 'fail' ? 'failed' : 'needs attention'}`,
      );
    expect(body).toContain(
      `What stood out:\n${items.join('\n')}\n- and 2 more\n`,
    );
    expect(body).not.toContain('needs fixing');
  });

  it('says when nothing that counts toward the score needs fixing', () => {
    const { body } = clientEmail(makeReport(), { siteUrl: SITE });

    expect(body).toContain(
      'Nothing in the checks that count toward the score needs fixing.',
    );
    expect(body).not.toContain('What stood out:');
  });

  it('says that nothing to fix is no clean result when the page could not be scored', () => {
    const unread = makeReport({
      checks: {
        'read.raw-text': { status: 'unknown' },
        'reach.sitemap': { status: 'unknown' },
        'read.semantic-html': { status: 'unknown' },
      },
    });
    unread.score = scoreChecks(unread.checks);
    expect(unread.score.assessable).toBe(false);
    expect(reportSections(unread).fixList).toEqual([]);
    const missing = reportSections(unread).notAssessed.length;
    expect(missing).toBe(3);

    const { body } = clientEmail(unread, { siteUrl: SITE });

    expect(body).toContain(
      `The scored checks that could be completed found nothing to fix. That is not a clean result: ${missing} checks could not be assessed.`,
    );
    expect(body).not.toContain('Nothing in the checks');
  });

  it('counts one check that could not be assessed in the singular', () => {
    const unread = makeReport({
      checks: { 'read.raw-text': { status: 'unknown' } },
    });
    unread.score = scoreChecks(unread.checks);
    expect(unread.score.assessable).toBe(false);
    expect(reportSections(unread).notAssessed).toHaveLength(1);

    const { body } = clientEmail(unread, { siteUrl: SITE });

    expect(body).toContain(
      'The scored checks that could be completed found nothing to fix. That is not a clean result: 1 check could not be assessed.',
    );
  });

  it('counts what could not be assessed as the report does, without Google or handled checks', () => {
    const unread = makeReport({
      checks: {
        'read.raw-text': { status: 'unknown' },
        'reach.sitemap': { status: 'unknown', handledByPlatform: true },
        'google.organization': { status: 'unknown' },
      },
    });
    unread.score = scoreChecks(unread.checks);
    expect(unread.score.assessable).toBe(false);
    expect(reportSections(unread).fixList).toEqual([]);
    // The score counts all three; the report's section holds one.
    expect(unread.score.total - unread.score.assessed).toBe(3);
    expect(reportSections(unread).notAssessed).toHaveLength(1);

    const { body } = clientEmail(unread, { siteUrl: SITE });

    expect(body).toContain(
      'That is not a clean result: 1 check could not be assessed.',
    );
    expect(body).not.toContain('3 checks could not be assessed');
  });

  it('says the first sentence alone when no score is given and nothing is missing from the report', () => {
    const report = makeReport();
    report.score = {
      ...report.score,
      assessable: false,
      score: null,
      reason: 'Too few checks could be completed.',
    };
    expect(reportSections(report).fixList).toEqual([]);
    expect(reportSections(report).notAssessed).toEqual([]);

    const { body } = clientEmail(report, { siteUrl: SITE });

    expect(body).toContain(
      '\n\nThe scored checks that could be completed found nothing to fix.\n\n',
    );
    expect(body).not.toContain('That is not a clean result');
    expect(body).not.toContain('Nothing in the checks');
  });

  it('picks the Google sentence by the most serious Google finding', () => {
    const gaps =
      "Its product data also has gaps against Google's rules for merchant listings.";
    const recommended =
      'Its product data also lacks some properties Google recommends for merchant listings.';
    const shortfall =
      "Some of its structured data also falls short of Google's guidelines.";
    const sentences = [gaps, recommended, shortfall];
    const said = (report: AuditReport) => {
      const { body } = clientEmail(report, { siteUrl: SITE });
      return sentences.filter((sentence) => body.includes(sentence));
    };

    const plain = makeReport();
    expect(
      reportSections(plain).google.map((check) => [check.id, check.status]),
    ).toContainEqual(['google.organization', 'warn']);
    expect(said(plain)).toEqual([shortfall]);

    expect(
      said(
        makeReport({
          checks: {
            'google.product-listing': { status: 'fail' },
            'google.product-recommended': { status: 'warn' },
          },
        }),
      ),
    ).toEqual([gaps]);

    expect(
      said(
        makeReport({
          checks: {
            'google.organization': { status: 'pass' },
            'google.product-recommended': { status: 'warn' },
          },
        }),
      ),
    ).toEqual([recommended]);

    expect(
      said(
        makeReport({
          checks: {
            'google.organization': { status: 'pass' },
            'google.jsonld-valid': { status: 'fail' },
          },
        }),
      ),
    ).toEqual([shortfall]);

    const clean = makeReport({
      checks: {
        'google.organization': { status: 'pass' },
        'google.jsonld-valid': { status: 'pass' },
      },
    });
    expect(
      reportSections(clean).google.every(
        (check) => check.status === 'pass' || check.status === 'na',
      ),
    ).toBe(true);
    expect(said(clean)).toEqual([]);
    expect(clientEmail(clean, { siteUrl: SITE }).body).not.toContain('Google');
  });

  it('gives the score, or says the page could not be scored', () => {
    const report = makeReport();
    const { body } = clientEmail(report, { siteUrl: SITE });
    expect(body).toContain(
      `It scored ${String(report.score.score)} out of 100 for reach and readability; ${report.score.assessed} of ${report.score.total} checks could be assessed.`,
    );

    const unread = makeReport({
      checks: { 'read.raw-text': { status: 'unknown' } },
    });
    unread.score = scoreChecks(unread.checks);
    expect(unread.score.assessable).toBe(false);
    const text = clientEmail(unread, { siteUrl: SITE }).body;
    expect(text).toContain(
      'It could not be scored, because too little of the page could be read from outside.',
    );
    expect(text).not.toMatch(/\d+ out of 100/);
  });

  it('uses none of the free text in the report', () => {
    const report = fiveFixes();
    const hostile = structuredClone(report);
    for (const check of hostile.checks) {
      check.title = HOSTILE;
      check.summary = HOSTILE;
      check.details = [{ label: HOSTILE, value: HOSTILE }];
    }
    hostile.fixContext.siteName = HOSTILE;
    hostile.botView.excerpt = HOSTILE;
    hostile.region = HOSTILE;

    expect(clientEmail(hostile, { siteUrl: SITE })).toStrictEqual(
      clientEmail(report, { siteUrl: SITE }),
    );
  });

  it('cleans the names the sender types', () => {
    const { body } = clientEmail(makeReport(), {
      siteUrl: SITE,
      recipientName: 'Ana\r\nBcc: x@y.example',
      senderName: `  ${'S'.repeat(100)}\t`,
    });

    expect(body.startsWith('Hi Ana Bcc: x@y.example,\n')).toBe(true);
    expect(body).not.toContain('\r');
    expect(body.endsWith(`\n\n${'S'.repeat(80)}\n`)).toBe(true);

    const plain = clientEmail(makeReport(), { siteUrl: SITE }).body;
    expect(plain.startsWith('Hi there,\n')).toBe(true);
    expect(plain.endsWith('\n\n[Your name]\n')).toBe(true);
  });

  it('links to the report, with the platform only when it differs', () => {
    const report = makeReport();
    const link = `${SITE}/report?url=${encodeURIComponent(report.url)}`;

    const detected = clientEmail(report, { siteUrl: SITE }).body;
    expect(detected).toContain(`copy-paste fixes for HTML:\n${link}\n`);

    const same = clientEmail(report, { siteUrl: SITE, platform: 'html' });
    expect(same.body).toContain(`${link}\n`);
    expect(same.body).not.toContain('&platform=');

    const webflow = clientEmail(report, { siteUrl: SITE, platform: 'webflow' });
    expect(webflow.body).toContain(
      `copy-paste fixes for Webflow:\n${link}&platform=webflow\n`,
    );

    expect(clientEmail(report).body).toContain(`${siteUrl()}/report?url=`);
  });

  it('makes no claim beyond the checks', () => {
    for (const report of [makeReport(), fiveFixes()]) {
      const { subject, body } = clientEmail(report, { siteUrl: SITE });
      expect(`${subject}\n${body}`).not.toMatch(BANNED);
      expect(body).toContain('do not promise');
    }
  });
});
