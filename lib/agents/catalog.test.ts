import { describe, expect, it, vi } from 'vitest';
import { getCheck } from '../audit/registry';
import { CHECK_DOCS } from '../data/check-docs';
import { generateFix, getFix } from '../fixes/registry';
import { FIX_META } from '../fixes/meta';
import { genericFixContext } from '../fixes/generic-context';
import { platformName } from '../fixes/vocabulary';
import { CHECK_IDS, FIX_IDS, PLATFORMS } from '../ids';
import { checkPath } from '../pages';
import { EVIDENCE_LABELS, weightNote } from '../report/labels';
import { HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import { FIX_MATRIX } from '@/test/helpers/fix-contract';
import { fixSnippet, listChecks } from './catalog';
import { GENERAL_FIX_NOTE, fixSnippetOutput, listChecksOutput } from './spec';
import { toolText } from './text';

const SITE = 'https://botside.example';

/** Every key of the value, at any depth. */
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

describe('listChecks', () => {
  const out = listChecks(SITE);

  it('works out the platforms of each fix once', () => {
    const spies = FIX_IDS.map((id) => vi.spyOn(getFix(id), 'generate'));
    try {
      const first = listChecks(SITE);
      const calls = spies.map((spy) => spy.mock.calls.length);
      const second = listChecks(SITE);
      expect(spies.map((spy) => spy.mock.calls.length)).toEqual(calls);
      expect(second).toEqual(first);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('matches its output schema exactly', () => {
    expect(listChecksOutput.parse(out)).toEqual(out);
  });

  it('lists the 18 checks in CHECK_IDS order, from the registries', () => {
    expect(out.checks.map((check) => check.id)).toEqual([...CHECK_IDS]);
    expect(out.checks).toHaveLength(18);
    for (const check of out.checks) {
      const definition = getCheck(check.id);
      expect(check.title, check.id).toBe(definition.title);
      expect(check.group, check.id).toBe(definition.group);
      expect(check.weight, check.id).toBe(definition.weight);
      expect(check.fixIds, check.id).toEqual(definition.fixIds);
      expect(check.evidence, check.id).toEqual({
        level: definition.evidence.level,
        label: EVIDENCE_LABELS[definition.evidence.level],
        scope: definition.evidence.scope,
      });
      expect(check.scoring, check.id).toBe(
        weightNote(definition.group, definition.weight),
      );
      expect(check.tests, check.id).toBe(CHECK_DOCS[check.id].tests);
      expect(check.decides, check.id).toBe(CHECK_DOCS[check.id].decides);
      expect(check.limits, check.id).toBe(CHECK_DOCS[check.id].limits);
      expect(check.docsUrl, check.id).toBe(SITE + checkPath(check.id));
    }
  });

  it('lists the 14 fixes in FIX_IDS order with the platforms that have a version', () => {
    expect(out.fixes.map((fix) => fix.id)).toEqual([...FIX_IDS]);
    for (const fix of out.fixes) {
      expect(fix.title, fix.id).toBe(FIX_META[fix.id].title);
      expect(fix.effort, fix.id).toBe(FIX_META[fix.id].effort);
      expect(fix.role, fix.id).toBe(FIX_META[fix.id].role);
      expect(fix.platforms, fix.id).toEqual(
        PLATFORMS.filter((platform) => FIX_MATRIX[fix.id][platform] !== null),
      );
    }
  });

  it('lists the 5 platforms with their names', () => {
    expect(out.platforms).toEqual(
      PLATFORMS.map((id) => ({ id, name: platformName(id) })),
    );
  });

  it('holds no why and fits in a tool result', () => {
    expect(keysOf(out)).not.toContain('why');
    expect(toolText(out).length).toBeLessThan(24_000);
  });
});

const PAIRS = FIX_IDS.flatMap((fixId) =>
  PLATFORMS.map((platform) => [fixId, platform] as const),
);

describe('fixSnippet', () => {
  it('covers 70 pairs, 4 of them without a snippet', () => {
    expect(PAIRS).toHaveLength(70);
    const empty = PAIRS.filter(
      ([fixId, platform]) => fixSnippet(fixId, platform).snippet === null,
    );
    expect(empty).toHaveLength(4);
    expect(empty.every(([fixId]) => fixId === 'next-metadata-in-head')).toBe(
      true,
    );
  });

  it.each(PAIRS)('%s for %s is the general version', (fixId, platform) => {
    const out = fixSnippet(fixId, platform);
    expect(fixSnippetOutput.parse(out)).toEqual(out);
    expect(out.fixId).toBe(fixId);
    expect(out.platform).toBe(platform);
    expect(out.platformName).toBe(platformName(platform));
    expect(out.title).toBe(FIX_META[fixId].title);
    expect(out.effort).toBe(FIX_META[fixId].effort);
    expect(out.role).toBe(FIX_META[fixId].role);
    expect(out.note).toBe(GENERAL_FIX_NOTE);
    expect(out.checkIds).toEqual(
      CHECK_IDS.filter((id) => getCheck(id).fixIds.includes(fixId)),
    );
    expect(keysOf(out)).not.toContain('why');

    const cell = FIX_MATRIX[fixId][platform];
    if (cell === null) {
      expect(out.snippet).toBeNull();
      expect(out.availablePlatforms).toEqual(['nextjs']);
      return;
    }
    const snippet = generateFix(fixId, genericFixContext(platform)).snippets[
      platform
    ];
    expect(snippet).toBeDefined();
    expect(out.snippet).toEqual({
      kind: snippet?.kind,
      lang: snippet?.lang,
      filename: snippet?.filename ?? null,
      code: snippet?.code,
      caveats: snippet?.caveats,
    });
    expect(out.availablePlatforms).toEqual(
      PLATFORMS.filter((other) => FIX_MATRIX[fixId][other] !== null),
    );
  });

  it('names the checks that offer product-jsonld', () => {
    expect(fixSnippet('product-jsonld', 'shopify').checkIds).toEqual([
      'google.jsonld-valid',
      'google.product-listing',
      'google.product-recommended',
    ]);
  });

  it('states no finding without a scan (fact V22)', () => {
    const finding = /Botside (saw|found|did not detect)|Your current /;
    let snippets = 0;
    for (const [fixId, platform] of PAIRS) {
      const { snippet } = fixSnippet(fixId, platform);
      if (snippet === null) continue;
      snippets += 1;
      const where = `${fixId} ${platform}`;
      for (const line of snippet.code.split('\n')) {
        expect(line, where).not.toMatch(finding);
      }
      for (const caveat of snippet.caveats) {
        expect(caveat, where).not.toMatch(finding);
      }
      for (const marker of HOSTILE_MARKERS) {
        expect(snippet.code, where).not.toContain(marker);
        expect(snippet.caveats.join('\n'), where).not.toContain(marker);
      }
    }
    expect(snippets).toBe(66);
  });
});
