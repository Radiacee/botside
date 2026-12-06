import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIX_IDS, type CheckId, type FixId } from '@/lib/ids';
import type { CheckOutcome } from '@/lib/types';
import { makeReport } from '@/test/helpers/report';
import { FIX_META, fixMeta } from './meta';
import { FIXES, fixesForReport, generateFix, getFix } from './registry';

afterEach(() => {
  vi.restoreAllMocks();
});

// A fix list, a Google panel and an optional item that offer fixes, and the two other checks
// that offer one in the default report, which the patch turns off.
const PATCH: Partial<Record<CheckId, Partial<CheckOutcome>>> = {
  'reach.sitemap': { status: 'warn', fixIds: ['sitemap'] },
  'read.raw-text': { status: 'fail', fixIds: ['app-shell-ssr'] },
  'google.product-listing': { status: 'fail', fixIds: ['product-jsonld'] },
  'google.product-recommended': { status: 'warn', fixIds: ['product-jsonld'] },
  'reach.content-signals': { status: 'info', fixIds: ['content-signals'] },
  'google.organization': { status: 'pass', fixIds: undefined },
  'agents.discovery-files': { status: 'info', fixIds: undefined },
};
const EXPECTED: [FixId, CheckId[]][] = [
  ['app-shell-ssr', ['read.raw-text']],
  ['sitemap', ['reach.sitemap']],
  ['product-jsonld', ['google.product-listing', 'google.product-recommended']],
  ['content-signals', ['reach.content-signals']],
];
const NOT_A_FIX = 'not-a-fix' as string as FixId;

const listed = (patch: Partial<Record<CheckId, Partial<CheckOutcome>>>) =>
  fixesForReport(makeReport({ checks: patch })).map((f) => [
    f.fix.id,
    f.checkIds,
  ]);

describe('FIXES and getFix', () => {
  it('hold one generator per fix, in FIX_IDS order', () => {
    expect(FIXES.map((f) => f.id)).toEqual([...FIX_IDS]);
    for (const id of FIX_IDS) expect(getFix(id).id).toBe(id);
  });
});

describe('FIX_META and fixMeta', () => {
  it('give every fix a short title and an honest why, which its generator keeps', () => {
    const ctx = makeReport().fixContext;
    for (const id of FIX_IDS) {
      const { title, why } = FIX_META[id];
      expect(title.length, id).toBeGreaterThan(10);
      expect(title.length, id).toBeLessThanOrEqual(60);
      expect(why.length, id).toBeLessThanOrEqual(300);
      expect(why.endsWith('.'), id).toBe(true);
      expect(`${title} ${why}`, id).not.toMatch(
        /boost|skyrocket|supercharge|dominate|unlock|guarantee|rank higher|more traffic|more sales|10x|game-chang/i,
      );
      expect(generateFix(id, ctx), id).toMatchObject(fixMeta(id)); // not `snippets`: Tasks 3-6 fill them in
    }
  });

  it('is a fix without its snippets', () => {
    expect(fixMeta('sitemap')).toStrictEqual({
      id: 'sitemap',
      title: 'Publish a sitemap',
      effort: 'hour',
      role: 'developer',
      why: FIX_META.sitemap.why,
    });
  });
});

describe('generateFix', () => {
  it("passes the context to the fix's generator", () => {
    const generate = vi.spyOn(getFix('sitemap'), 'generate');
    const ctx = makeReport().fixContext;

    generateFix('sitemap', ctx);

    expect(generate).toHaveBeenCalledExactlyOnceWith(ctx);
  });

  it('gives the metadata and no snippets when the generator throws, and logs the failure', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(getFix('sitemap'), 'generate').mockImplementation(() => {
      throw new Error('broken');
    });

    expect(generateFix('sitemap', makeReport().fixContext)).toStrictEqual({
      ...fixMeta('sitemap'),
      snippets: {},
    });
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toEqual({
      event: 'fix-failed',
      fix: 'sitemap',
      error: 'Error',
      message: 'broken',
    });
  });
});

describe('fixesForReport', () => {
  it('lists each fix once, from the fix list, the Google group and the optional items, in that order', () => {
    const unnamed = makeReport().checks.filter((check) => !(check.id in PATCH));
    expect(unnamed.flatMap((check) => check.fixIds ?? [])).toEqual([]);

    expect(listed(PATCH)).toEqual(EXPECTED);
  });

  it("generates each fix once, from the report's fix context", () => {
    const generate = vi.spyOn(getFix('product-jsonld'), 'generate');
    const report = makeReport({ checks: PATCH });

    const product = fixesForReport(report).find(
      (f) => f.fix.id === 'product-jsonld',
    );

    expect(generate).toHaveBeenCalledExactlyOnceWith(report.fixContext);
    expect(product?.fix).toMatchObject(fixMeta('product-jsonld'));
  });

  it('offers no fix from a check that is handled, passed, not assessed or not applicable', () => {
    expect(
      listed({
        ...PATCH,
        'reach.robots-ai': {
          status: 'fail',
          handledByPlatform: true,
          fixIds: ['robots-ai-rules'],
        },
        'reach.indexability': { status: 'pass', fixIds: ['noindex-removal'] },
        'read.metadata-in-head': {
          status: 'unknown',
          fixIds: ['meta-open-graph'],
        },
        'read.key-facts': { status: 'na', fixIds: ['robots-unblock-policies'] },
      }),
    ).toEqual(EXPECTED);
  });

  it('skips a fix id it does not know', () => {
    expect(
      listed({
        ...PATCH,
        'reach.fetch': { status: 'fail', fixIds: [NOT_A_FIX] },
        'reach.indexability': {
          status: 'fail',
          fixIds: [NOT_A_FIX, 'noindex-removal'],
        },
      }),
    ).toEqual([['noindex-removal', ['reach.indexability']], ...EXPECTED]);
  });

  it('lists nothing when no check offers a fix', () => {
    expect(
      listed({
        'reach.content-signals': { fixIds: undefined },
        'google.organization': { fixIds: undefined },
        'agents.discovery-files': { fixIds: undefined },
      }),
    ).toEqual([]);
  });
});
