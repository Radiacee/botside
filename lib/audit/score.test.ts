import { describe, expect, it } from 'vitest';
import { CHECK_IDS, type CheckId, type Group } from '../ids';
import { HOSTILE } from '@/test/helpers/fix-context';
import type { CheckResult, Status } from '../types';
import { getCheck } from './registry';
import { notAssessableCode, scoreChecks } from './score';

/** A result for `id` with the registry's metadata. */
function r(id: CheckId, status: Status): CheckResult {
  const { group, title, evidence, weight } = getCheck(id);
  return { id, group, title, evidence, weight, status, summary: status };
}

/** One result per check: `pass` unless `statuses` says otherwise. */
function results(
  statuses: Partial<Record<CheckId, Status>> = {},
): CheckResult[] {
  return CHECK_IDS.map((id) => r(id, statuses[id] ?? 'pass'));
}

/** The same status for every check in `groups`. */
function every(
  groups: readonly Group[],
  status: Status,
): Partial<Record<CheckId, Status>> {
  const ids = CHECK_IDS.filter((id) => groups.includes(getCheck(id).group));
  return Object.fromEntries(ids.map((id) => [id, status]));
}

const STATUSES = ['pass', 'warn', 'fail', 'info', 'na', 'unknown'] as const;

describe('scoreChecks', () => {
  // Applicable weight with every check assessed: reach 8+8+8+3+3, read 8+5+3+3+1 = 50.

  it('scores 100 when every check passes', () => {
    expect(scoreChecks(results())).toEqual({
      version: 1,
      assessable: true,
      score: 100,
      capped: false,
      reason: null,
      groups: { reach: 100, read: 100 },
      assessed: 18,
      total: 18,
    });
  });

  it('counts a warning at half its weight', () => {
    // round(100 × 46 / 50); reach: round(100 × 26 / 30)
    expect(scoreChecks(results({ 'reach.fetch': 'warn' }))).toMatchObject({
      score: 92,
      capped: false,
      groups: { reach: 87, read: 100 },
    });
  });

  it('caps the score at 49 when a critical check fails', () => {
    // computed round(100 × 42 / 50) = 84; read: round(100 × 12 / 20)
    expect(scoreChecks(results({ 'read.raw-text': 'fail' }))).toMatchObject({
      assessable: true,
      score: 49,
      capped: true,
      groups: { reach: 100, read: 60 },
    });
  });

  it('does not cap for a failed check below critical weight', () => {
    expect(scoreChecks(results({ 'reach.sitemap': 'fail' }))).toMatchObject({
      score: 94,
      capped: false,
    });
  });

  it('keeps a computed score that is already below the cap, uncapped', () => {
    const s = scoreChecks(
      results({
        'reach.fetch': 'fail',
        'reach.robots-ai': 'fail',
        'reach.indexability': 'fail',
        'read.raw-text': 'fail',
      }),
    );
    // round(100 × 18 / 50)
    expect(s).toMatchObject({ assessable: true, score: 36, capped: false });
  });

  it.each(['unknown', 'na', 'info'] as const)(
    'is not assessable when read.raw-text is %s',
    (status) => {
      const s = scoreChecks(results({ 'read.raw-text': status }));
      expect(s).toMatchObject({
        assessable: false,
        score: null,
        capped: false,
        groups: { reach: 100, read: 100 },
      });
      expect(s.reason).toMatch(/content/);
    },
  );

  it('gives a reason that is also true for a page cut off at the size limit', () => {
    // read.raw-text is unknown, too, when only a part of a large page was read.
    expect(scoreChecks(results({ 'read.raw-text': 'unknown' })).reason).toBe(
      "Botside could not read enough of this page's content, so a score would be misleading.",
    );
  });

  it('is not assessable when under 60% of the applicable weight was assessed', () => {
    // 24 of 50 unknown: 26 assessed is 52%
    const s = scoreChecks(
      results({
        'reach.fetch': 'unknown',
        'reach.robots-ai': 'unknown',
        'reach.indexability': 'unknown',
      }),
    );
    expect(s).toMatchObject({
      assessable: false,
      score: null,
      capped: false,
      groups: { reach: 100, read: 100 },
    });
    expect(s.reason).toEqual(expect.any(String));
    expect(s.reason).not.toBe(
      scoreChecks(results({ 'read.raw-text': 'unknown' })).reason,
    );
  });

  it('is assessable at exactly 60% of the applicable weight', () => {
    // 8+8+3+1 = 20 of 50 unknown: 30 assessed is 60%
    const s = scoreChecks(
      results({
        'reach.fetch': 'unknown',
        'reach.robots-ai': 'unknown',
        'reach.sitemap': 'unknown',
        'read.semantic-html': 'unknown',
      }),
    );
    expect(s).toMatchObject({ assessable: true, score: 100, reason: null });
  });

  // A failed critical check would cap a score; when there is none, it changes nothing.
  it('withholds the score for low coverage, uncapped, when read.raw-text fails', () => {
    // 24 of 50 unknown: 26 assessed is 52%. Scored anyway, round(100 × 18 / 26) = 69
    // would be capped at 49.
    const unknownReach = {
      'reach.fetch': 'unknown',
      'reach.robots-ai': 'unknown',
      'reach.indexability': 'unknown',
    } as const;
    const s = scoreChecks(
      results({ ...unknownReach, 'read.raw-text': 'fail' }),
    );
    expect(s).toMatchObject({
      assessable: false,
      score: null,
      capped: false,
      reason: scoreChecks(results(unknownReach)).reason,
      groups: { reach: 100, read: 60 },
    });
  });

  it('withholds the score for unread content, uncapped, when reach.fetch fails', () => {
    // 42 of 50 assessed is 84%. Scored anyway, round(100 × 34 / 42) = 81 would be capped
    // at 49.
    const s = scoreChecks(
      results({ 'reach.fetch': 'fail', 'read.raw-text': 'unknown' }),
    );
    expect(s).toMatchObject({
      assessable: false,
      score: null,
      capped: false,
      reason: scoreChecks(results({ 'read.raw-text': 'unknown' })).reason,
      groups: { reach: 73, read: 100 },
    });
    expect(s.reason).toMatch(/content/);
  });

  it('leaves checks that do not apply out of both sums', () => {
    // Applicable 50 − 5 − 3 = 42, of which 16 is unknown: 26 assessed is 62% (52% of 50).
    // Score round(100 × 24.5 / 26); with the na checks counted it would be 72.
    const s = scoreChecks(
      results({
        'read.key-facts': 'na',
        'read.reviews-visible': 'na',
        'reach.fetch': 'unknown',
        'reach.robots-ai': 'unknown',
        'read.metadata-in-head': 'warn',
      }),
    );
    expect(s).toMatchObject({ assessable: true, score: 94, capped: false });
  });

  it.each(STATUSES)(
    'ignores Google and Agents checks with status %s',
    (status) => {
      const base = scoreChecks(results({ 'reach.fetch': 'warn' }));
      const s = scoreChecks(
        results({
          ...every(['google', 'agents'], status),
          'reach.fetch': 'warn',
        }),
      );
      expect(s).toMatchObject({
        assessable: base.assessable,
        score: base.score,
        capped: base.capped,
        reason: base.reason,
        groups: base.groups,
      });
    },
  );

  it('counts checks that apply, and those assessed, across every group', () => {
    const s = scoreChecks(
      results({
        'reach.content-signals': 'info',
        'reach.sitemap': 'fail',
        'read.semantic-html': 'warn',
        'google.organization': 'na',
        'agents.ucp-profile': 'unknown',
      }),
    );
    expect(s).toMatchObject({ total: 17, assessed: 16 });
  });

  it('gives a group no sub-score when none of its checks was assessed', () => {
    // 30 of 50 unknown, so the headline is not assessable either.
    expect(scoreChecks(results(every(['reach'], 'unknown')))).toMatchObject({
      assessable: false,
      groups: { reach: null, read: 100 },
    });
  });
});

describe('notAssessableCode', () => {
  it('is null for no reason', () => {
    expect(notAssessableCode(null)).toBeNull();
  });

  it("names the reason scoreChecks gives when the page's content was not read", () => {
    const { reason } = scoreChecks(results({ 'read.raw-text': 'unknown' }));
    expect(notAssessableCode(reason)).toBe('content-not-read');
  });

  it('names the reason scoreChecks gives when too few checks were assessed', () => {
    // 24 of 50 unknown: 26 assessed is 52%
    const { reason } = scoreChecks(
      results({
        'reach.fetch': 'unknown',
        'reach.robots-ai': 'unknown',
        'reach.indexability': 'unknown',
      }),
    );
    expect(notAssessableCode(reason)).toBe('too-few-checks');
  });

  it.each(['anything else', HOSTILE])(
    'is other for a sentence scoreChecks does not write: %s',
    (reason) => {
      expect(notAssessableCode(reason)).toBe('other');
    },
  );
});
