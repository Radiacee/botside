import { describe, expect, it } from 'vitest';
import { CHECK_IDS, FIX_IDS, SOURCE_IDS } from '../ids';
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
