import { describe, expect, it } from 'vitest';
import type { CatalogView, ReportView } from '@/lib/report/view-types';
import { HOSTILE } from './fix-context';
import {
  hostileReportView,
  makeCatalogView,
  makeCheckView,
  makeFixView,
  makeReportView,
} from './report-view';

const CATALOG_KINDS: CatalogView['kind'][] = [
  'none',
  'offer',
  'sample',
  'unavailable',
  'refused',
];

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** Every check of a view, in section order. */
function checksOf(view: ReportView) {
  return [
    ...view.fixList,
    ...view.google,
    ...view.handled,
    ...view.optional,
    ...view.passed,
    ...view.notAssessed,
    ...view.notApplicable,
  ];
}

describe('makeReportView', () => {
  it('is a live Shopify report with every section filled', () => {
    const view = makeReportView();
    expect(view.mode).toBe('live');
    expect(view.platform.detected).toBe('shopify');
    expect(view.tabs).toHaveLength(5);
    expect(view.fixList.map((check) => check.status)).toEqual(['fail', 'warn']);
    expect(view.google).toHaveLength(4);
    expect(view.googleVerdict.state).toBe('not-eligible');
    expect(view.googleVerdict.missingRequired).toHaveLength(2);
    expect(view.googleVerdict.missingRecommended).toHaveLength(2);
    expect(view.handled).toHaveLength(1);
    expect(view.handled[0].managedNote).not.toBeNull();
    expect(view.optional).toHaveLength(1);
    expect(view.passed).toHaveLength(3);
    expect(view.notAssessed).toHaveLength(1);
    expect(view.notApplicable).toHaveLength(1);
    expect(view.botView.facts.map((fact) => fact.state).sort()).toEqual([
      'found',
      'jsonld-only',
      'missing',
      'unknown',
    ]);
    expect(view.fetches).toHaveLength(7);
    expect(new Set(view.fetches.map((row) => row.state))).toEqual(
      new Set(['done', 'failed', 'skipped']),
    );
    expect(view.actions.rescan).not.toBeNull();
    expect(view.actions.rescanWait).not.toBeNull();
    expect(view.actions.markdownHref).not.toBeNull();
    expect(view.actions.email).not.toBeNull();
    expect(view.score.assessable && view.score.capNote).toBeTruthy();
  });

  it('prints a Liquid code fix under the failed check and instructions under the warned one', () => {
    const [failed, warned] = makeReportView().fixList;
    const code = failed.fixes[0].snippet;
    expect(code?.kind).toBe('code');
    if (code?.kind !== 'code') return;
    expect(code.code.lang).toBe('liquid');
    expect(code.filename).not.toBeNull();
    expect(code.caveats).toHaveLength(2);
    expect(failed.fixes[0].tabs).toHaveLength(5);

    const steps = warned.fixes[0].snippet;
    expect(steps?.kind).toBe('instructions');
    if (steps?.kind !== 'instructions') return;
    expect(steps.steps).toHaveLength(3);
    expect(steps.blocks).toHaveLength(1);
    expect(warned.fixRefs).toEqual([
      { title: failed.fixes[0].title, anchor: failed.fixes[0].anchor },
    ]);
  });

  it('holds code HTML in the fallback form of lib/highlight.ts', () => {
    const [failed] = makeReportView().fixList;
    const snippet = failed.fixes[0].snippet;
    if (snippet?.kind !== 'code') throw new Error('expected a code snippet');
    expect(snippet.code.html).toMatch(
      /^<pre class="shiki botside" tabindex="0"><code>[^<]*<\/code><\/pre>$/,
    );
  });

  it('merges overrides key by key, replaces arrays, and swaps a union member whole', () => {
    const view = makeReportView({
      host: 'other.example',
      platform: { shown: 'wordpress', overridden: true },
      passed: [],
      score: {
        assessable: false,
        reason: 'Too few checks.',
        assessed: 3,
        total: 18,
      },
    });
    expect(view.host).toBe('other.example');
    expect(view.platform.shown).toBe('wordpress');
    expect(view.platform.detected).toBe('shopify');
    expect(view.passed).toEqual([]);
    expect(view.score).toEqual({
      assessable: false,
      reason: 'Too few checks.',
      assessed: 3,
      total: 18,
    });
  });

  it('returns a fresh object on each call', () => {
    const view = makeReportView();
    view.fixList.pop();
    expect(makeReportView().fixList).toHaveLength(2);
  });

  it('survives a JSON round trip unchanged', () => {
    const view = makeReportView();
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });
});

describe('hostileReportView', () => {
  it('survives a JSON round trip unchanged', () => {
    const view = hostileReportView();
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it('puts the hostile string in every field a scanned site can reach', () => {
    const view = hostileReportView();
    expect(count(JSON.stringify(view), '{{ 7*7 }}')).toBeGreaterThanOrEqual(20);
    expect(view.url).toBe(HOSTILE);
    expect(view.host).toBe(HOSTILE);
    expect(view.platform.signals).toContain(HOSTILE);
    expect(view.samplePage?.url).toBe(HOSTILE);
    expect(view.botView.excerpt).toContain(HOSTILE);
    expect(view.googleVerdict.missingRequired).toContain(HOSTILE);
    expect(view.googleVerdict.missingRecommended).toContain(HOSTILE);
    for (const check of checksOf(view)) {
      expect(check.summary, check.id).toContain(HOSTILE);
      expect(check.evidence.scope, check.id).toContain(HOSTILE);
      for (const detail of check.details) {
        expect(detail.label).toContain(HOSTILE);
        expect(detail.value).toContain(HOSTILE);
      }
      for (const fix of check.fixes) {
        expect(fix.title).toContain(HOSTILE);
        expect(fix.why).toContain(HOSTILE);
        const snippet = fix.snippet;
        if (snippet === null) continue;
        for (const caveat of snippet.caveats) expect(caveat).toContain(HOSTILE);
        if (snippet.kind === 'code') {
          expect(snippet.code.code).toContain(HOSTILE);
        } else {
          for (const step of snippet.steps) {
            expect(
              step.some(
                (part) => part.kind === 'text' && part.text.includes(HOSTILE),
              ),
            ).toBe(true);
          }
          for (const block of snippet.blocks)
            expect(block.code).toContain(HOSTILE);
        }
      }
    }
    for (const row of view.fetches) expect(row.url).toBe(HOSTILE);
  });

  it('has no link to a scanned address', () => {
    const view = hostileReportView();
    expect(view.href).toBeNull();
    expect(view.samplePage?.href).toBeNull();
  });
});

describe('makeFixView and makeCheckView', () => {
  it('take overrides', () => {
    expect(makeFixView({ title: 'T' }).title).toBe('T');
    expect(makeCheckView({ status: 'pass' }).status).toBe('pass');
    expect(makeCheckView().fixes).toEqual([]);
  });
});

describe('makeCatalogView', () => {
  it.each(CATALOG_KINDS)(
    'gives a %s view that survives a JSON round trip',
    (kind) => {
      const view = makeCatalogView(kind);
      expect(view.kind).toBe(kind);
      expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    },
  );

  it('gives a sample with rows, gaps, unknowns and a sort', () => {
    const view = makeCatalogView('sample');
    if (view.kind !== 'sample') throw new Error('expected a sample');
    expect(view.rows.length).toBeGreaterThanOrEqual(3);
    expect(view.rows.some((row) => row.gaps.length > 0)).toBe(true);
    expect(view.rows.some((row) => row.unknown.length > 0)).toBe(true);
    expect(Object.keys(view.sort?.hrefs ?? {}).sort()).toEqual([
      'gaps',
      'images',
      'title',
      'words',
    ]);
  });
});
