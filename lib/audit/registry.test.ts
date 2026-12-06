import { describe, expect, it } from 'vitest';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { CHECK_IDS, FIX_IDS, SOURCE_IDS, type CheckId } from '../ids';
import { CHECKS, getCheck } from './registry';

describe('CHECKS', () => {
  it('lists every check in CHECK_IDS order', () => {
    expect(CHECKS.map((c) => c.id)).toEqual([...CHECK_IDS]);
  });

  it('holds consistent metadata', () => {
    for (const c of CHECKS) {
      expect(c.id.startsWith(c.group + '.')).toBe(true);
      expect(c.evidence.scope.length).toBeGreaterThan(10);
      for (const f of c.fixIds) expect(FIX_IDS).toContain(f);
      for (const s of c.evidence.sourceIds) expect(SOURCE_IDS).toContain(s);
      if (
        c.group === 'google' ||
        c.group === 'agents' ||
        c.evidence.level === 'unproven'
      )
        expect(c.weight).toBe('none');
    }
  });
});

describe('getCheck', () => {
  it('returns the definition for every id', () => {
    for (const id of CHECK_IDS) expect(getCheck(id).id).toBe(id);
  });
});

describe('a page that could not be read', () => {
  // A store's home page whose request timed out.
  const s = makeSnapshot({
    siteType: 'store',
    pageType: 'home',
    page: {
      result: failFetch('timeout'),
      html: null,
      facts: null,
      structured: null,
    },
  });
  const NEEDS_PAGE: CheckId[] = [
    'reach.indexability',
    'reach.redirects-canonical',
    'read.raw-text',
    'read.semantic-html',
    'read.metadata-in-head',
    'read.key-facts',
    'read.reviews-visible',
    'google.jsonld-valid',
    'google.organization',
    'google.product-listing',
    'google.product-recommended',
    'agents.ucp-profile',
  ];

  it.each(NEEDS_PAGE)(
    '%s says why, in the sentence every check shares',
    (id) => {
      expect(getCheck(id).run(s)).toEqual({
        status: 'unknown',
        summary: expect.stringMatching(
          /^This page could not be read because it timed out, so Botside could not check [^.]+\.$/,
        ),
      });
    },
  );

  it('is not given as the reason by any other check', () => {
    for (const check of CHECKS) {
      if (NEEDS_PAGE.includes(check.id)) continue;
      expect(check.run(s).summary).not.toMatch(
        /could not read this page|page could not be read/i,
      );
    }
  });
});
