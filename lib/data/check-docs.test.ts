import { describe, expect, it } from 'vitest';
import { CHECK_IDS } from '../ids';
import { CHECK_DOCS } from './check-docs';
import { POLICY } from './policy-facts';

const FIELDS = ['tests', 'decides', 'limits'] as const;

describe('CHECK_DOCS', () => {
  it('has the three texts of every check, and no others', () => {
    expect(Object.keys(CHECK_DOCS).toSorted()).toEqual(
      [...CHECK_IDS].toSorted(),
    );
    for (const id of CHECK_IDS) {
      expect(Object.keys(CHECK_DOCS[id]).toSorted(), id).toEqual(
        [...FIELDS].toSorted(),
      );
    }
  });

  it('keeps each text between 40 and 420 characters, ending with a full stop', () => {
    for (const id of CHECK_IDS) {
      for (const field of FIELDS) {
        const text = CHECK_DOCS[id][field];
        const where = `${id} ${field}`;
        expect(text.length, where).toBeGreaterThanOrEqual(40);
        expect(text.length, where).toBeLessThanOrEqual(420);
        expect(text.endsWith('.'), where).toBe(true);
      }
    }
  });

  it('names an outcome in every decides text', () => {
    for (const id of CHECK_IDS) {
      expect(CHECK_DOCS[id].decides, id).toMatch(
        /Pass|Warning|Fail|informational/,
      );
    }
  });

  it('says what the method cannot see where it matters most', () => {
    expect(CHECK_DOCS['reach.fetch'].limits).toContain('unverified');
    expect(CHECK_DOCS['agents.discovery-files'].limits).toContain(
      'never fetched',
    );
  });

  it('interpolates every placeholder', () => {
    for (const id of CHECK_IDS) {
      for (const field of FIELDS) {
        expect(CHECK_DOCS[id][field], `${id} ${field}`).not.toContain('{');
        expect(CHECK_DOCS[id][field], `${id} ${field}`).not.toContain('}');
      }
    }
  });

  it('takes its numbers from POLICY', () => {
    expect(CHECK_DOCS['reach.redirects-canonical'].decides).toContain(
      `more than ${String(POLICY.redirectsOk)} redirects`,
    );
    expect(CHECK_DOCS['read.raw-text'].decides).toContain(
      `fewer than ${String(POLICY.thinTextWords)} words`,
    );
    expect(CHECK_DOCS['read.raw-text'].limits).toContain(
      `larger than ${String(POLICY.maxHtmlMegabytes)} MB`,
    );
  });
});
