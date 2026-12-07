import { load } from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { PLATFORM_MANAGED } from '@/lib/data/platform-managed';
import { POLICY } from '@/lib/data/policy-facts';
import * as registry from '@/lib/fixes/registry';
import { CHECK_IDS, type CheckId, type Platform } from '@/lib/ids';
import { exportPath, reportPath } from '@/lib/pages';
import type { AuditReport, CheckOutcome, FetchSummary } from '@/lib/types';
import { HOSTILE, hostileContext } from '@/test/helpers/fix-context';
import { makeReport } from '@/test/helpers/report';
import { failFetch } from '@/test/helpers/snapshot';
import { clientEmail } from './client-email';
import { parseInstructions } from './instructions';
import {
  buildReportView,
  fetchRowView,
  liveTabHref,
  sampleTabHref,
  type ReportViewOptions,
} from './view';
import type {
  CheckView,
  FixView,
  HighlightedCode,
  ReportView,
  SnippetLang,
} from './view-types';

vi.mock('@/lib/fixes/registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/fixes/registry')>();
  return { ...real, fixesForReport: vi.fn(real.fixesForReport) };
});

const SITE = 'https://botside.example';
const fake = async (code: string, lang: SnippetLang) =>
  '<pre data-lang="' + lang + '"></pre>';
const rejecting = () => Promise.reject(new Error('no highlighter'));

// The checks and fixes of PATCH in lib/fixes/registry.test.ts: four fixes, one offered twice.
const PATCH: Partial<Record<CheckId, Partial<CheckOutcome>>> = {
  'reach.sitemap': { status: 'warn', fixIds: ['sitemap'] },
  'read.raw-text': { status: 'fail', fixIds: ['app-shell-ssr'] },
  'google.product-listing': { status: 'fail', fixIds: ['product-jsonld'] },
  'google.product-recommended': { status: 'warn', fixIds: ['product-jsonld'] },
  'reach.content-signals': { status: 'info', fixIds: ['content-signals'] },
  'google.organization': { status: 'pass', fixIds: undefined },
  'agents.discovery-files': { status: 'info', fixIds: undefined },
};
const SECTIONS = [
  'fixList',
  'google',
  'handled',
  'optional',
  'passed',
  'notAssessed',
  'notApplicable',
] as const;

function options(
  overrides: Partial<ReportViewOptions> = {},
): ReportViewOptions {
  return {
    mode: 'live',
    platform: null,
    tabHref: liveTabHref('https://healthy.example/'),
    siteUrl: SITE,
    highlight: fake,
    ...overrides,
  };
}

function shopifyReport(
  patch: Parameters<typeof makeReport>[0] = {},
): AuditReport {
  return makeReport({
    ...patch,
    snapshot: {
      detection: {
        platform: 'shopify',
        confidence: 'high',
        signals: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'],
      },
    },
  });
}

function checks(view: ReportView): CheckView[] {
  return SECTIONS.flatMap((section) => view[section]);
}

function fixes(view: ReportView): FixView[] {
  return checks(view).flatMap((check) => check.fixes);
}

function check(view: ReportView, id: CheckId): CheckView {
  const found = checks(view).find((item) => item.id === id);
  if (found === undefined) throw new Error(`no view of ${id}`);
  return found;
}

/** Every HighlightedCode in a view, wherever it sits. */
function highlighted(value: unknown): HighlightedCode[] {
  if (Array.isArray(value)) return value.flatMap(highlighted);
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Record<string, unknown>;
  if (
    typeof record.html === 'string' &&
    typeof record.code === 'string' &&
    typeof record.lang === 'string'
  ) {
    return [record as unknown as HighlightedCode];
  }
  return Object.values(record).flatMap(highlighted);
}

describe('buildReportView', () => {
  it('holds 18 check views with 18 ids, and unique anchors', async () => {
    const view = await buildReportView(makeReport(), options());

    const ids = checks(view).map((item) => item.id);
    expect(ids).toHaveLength(18);
    expect(new Set(ids)).toEqual(new Set(CHECK_IDS));
    const anchors = [
      ...checks(view).map((item) => item.anchor),
      ...fixes(view).map((fix) => fix.anchor),
    ];
    expect(fixes(view).length).toBeGreaterThan(0);
    expect(new Set(anchors).size).toBe(anchors.length);
  });

  it('is plain JSON, and the same for the same report', async () => {
    const report = makeReport({ checks: PATCH });

    const view = await buildReportView(report, options());

    expect(JSON.parse(JSON.stringify(view))).toStrictEqual(view);
    expect(await buildReportView(report, options())).toStrictEqual(view);
  });

  it('describes the page, the scan and the bot view', async () => {
    const report = makeReport();
    report.region = 'fra1';

    const view = await buildReportView(report, options());

    expect(view).toMatchObject({
      mode: 'live',
      url: 'https://healthy.example/',
      href: 'https://healthy.example/',
      host: 'healthy.example',
      scannedAt: '2026-12-05 12:00 UTC',
      region: 'fra1',
      samplePage: null,
      hire: { url: AUTHOR.hireUrl, name: AUTHOR.name },
    });
    expect(view.botView).toMatchObject({
      excerpt: report.botView.excerpt,
      truncated: report.botView.truncated,
      wordCount: report.botView.wordCount,
    });
    expect(view.botView.size).toMatch(/^\d+(\.\d)? (B|KB)$/);
  });

  it('gives each fact chip its label', async () => {
    const report = makeReport();
    report.botView.facts = [
      { label: 'Price', state: 'jsonld-only' },
      { label: 'Rating', state: 'unknown' },
    ];

    const view = await buildReportView(report, options());

    expect(view.botView.facts).toStrictEqual([
      {
        label: 'Price',
        state: 'jsonld-only',
        stateLabel: 'only in structured data',
      },
      { label: 'Rating', state: 'unknown', stateLabel: 'could not be read' },
    ]);
  });

  it('links the sampled product page only when it is a public address', async () => {
    const report = makeReport();
    report.samplePage = 'https://healthy.example/products/lamp';
    const hostile = makeReport();
    hostile.samplePage = HOSTILE;

    const view = await buildReportView(report, options());
    const inert = await buildReportView(hostile, options());

    expect(view.samplePage).toStrictEqual({
      url: 'https://healthy.example/products/lamp',
      href: 'https://healthy.example/products/lamp',
    });
    expect(inert.samplePage).toStrictEqual({ url: HOSTILE, href: null });
  });

  describe('fix printing', () => {
    it('prints each fix once, under the first check that offers it', async () => {
      const view = await buildReportView(
        makeReport({ checks: PATCH }),
        options(),
      );

      const printed = fixes(view).map((fix) => fix.id);
      expect(printed.toSorted()).toEqual([
        'app-shell-ssr',
        'content-signals',
        'product-jsonld',
        'sitemap',
      ]);
      expect(
        check(view, 'google.product-listing').fixes.map((fix) => fix.id),
      ).toEqual(['product-jsonld']);
      const product = check(view, 'google.product-listing').fixes[0];
      expect(check(view, 'google.product-recommended')).toMatchObject({
        fixes: [],
        fixRefs: [{ title: product.title, anchor: 'fix-product-jsonld' }],
      });
    });

    it('labels a fix by the fix kit', async () => {
      const view = await buildReportView(
        makeReport({ checks: PATCH }),
        options(),
      );

      const sitemap = check(view, 'reach.sitemap').fixes[0];
      const fix = registry
        .fixesForReport(makeReport({ checks: PATCH }))
        .find((item) => item.fix.id === 'sitemap')?.fix;
      expect(sitemap).toMatchObject({
        id: 'sitemap',
        anchor: 'fix-sitemap',
        title: fix?.title,
        why: fix?.why,
        platformName: 'HTML',
      });
      expect(sitemap.effort).toMatch(
        /^(A few minutes|About an hour|About half a day)$/,
      );
      expect(sitemap.role).toMatch(/^For /);
    });
  });

  describe('platform', () => {
    it('shows the detected platform when none is asked for', async () => {
      const view = await buildReportView(shopifyReport(), options());

      expect(view.platform).toStrictEqual({
        detected: 'shopify',
        detectedName: 'Shopify',
        confidence: 'high confidence',
        signals: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
        shown: 'shopify',
        shownName: 'Shopify',
        overridden: false,
        undetected: false,
      });
      expect(view.tabs.map((tab) => tab.platform)).toEqual([
        'shopify',
        'wordpress',
        'webflow',
        'nextjs',
        'html',
      ]);
      expect(view.tabs[0]).toMatchObject({
        label: 'Shopify',
        current: true,
        detected: true,
      });
      expect(view.tabs.filter((tab) => tab.current)).toHaveLength(1);
    });

    it('marks a page without platform signals as undetected, from the confidence level', async () => {
      const view = await buildReportView(makeReport(), options());

      expect(view.platform).toMatchObject({
        detected: 'html',
        confidence: 'low confidence',
        undetected: true,
      });
    });

    it('shows the platform asked for, and keeps it in the actions', async () => {
      const report = shopifyReport({ checks: PATCH });

      const view = await buildReportView(
        report,
        options({ platform: 'webflow' }),
      );

      expect(view.platform).toMatchObject({
        shown: 'webflow',
        shownName: 'Webflow',
        overridden: true,
      });
      const tab = (platform: Platform) =>
        view.tabs.find((item) => item.platform === platform);
      expect(tab('webflow')).toMatchObject({ current: true, detected: false });
      expect(tab('shopify')).toMatchObject({ current: false, detected: true });
      expect(fixes(view).length).toBeGreaterThan(0);
      for (const fix of fixes(view)) {
        expect(fix.platformName).toBe('Webflow');
        if (fix.snippet !== null) expect(fix.snippet.platform).toBe('webflow');
      }
      expect(view.actions.rescan).toStrictEqual({
        url: report.url,
        platform: 'webflow',
      });
      expect(view.actions.markdownHref).toBe(exportPath(report.url, 'webflow'));
      expect(view.actions.markdownHref).toContain('platform=webflow');
    });
  });

  describe('tab links', () => {
    it('lead to the live report, without a platform for the detected one', async () => {
      const report = shopifyReport({ checks: PATCH });

      const view = await buildReportView(
        report,
        options({ tabHref: liveTabHref(report.url) }),
      );

      for (const tab of view.tabs) {
        if (tab.detected) {
          expect(tab.href).toBe(reportPath(report.url));
          expect(tab.href).not.toContain('platform');
        } else {
          expect(tab.href.endsWith(`&platform=${tab.platform}`)).toBe(true);
        }
      }
      for (const fix of fixes(view)) {
        expect(fix.tabs.length).toBeGreaterThan(0);
        for (const tab of fix.tabs) {
          expect(tab.href.endsWith(`#fix-${fix.id}`)).toBe(true);
          const page = tab.detected
            ? reportPath(report.url)
            : reportPath(report.url, { platform: tab.platform });
          expect(tab.href).toBe(`${page}#fix-${fix.id}`);
        }
      }
    });

    it('lead to the sample pages by path', async () => {
      const view = await buildReportView(
        shopifyReport({ checks: PATCH }),
        options({ mode: 'sample', tabHref: sampleTabHref('shopify-store') }),
      );

      expect(view.tabs.map((tab) => tab.href)).toEqual([
        '/report/sample/shopify-store',
        '/report/sample/shopify-store/wordpress',
        '/report/sample/shopify-store/webflow',
        '/report/sample/shopify-store/nextjs',
        '/report/sample/shopify-store/html',
      ]);
      const sitemap = fixes(view).find((fix) => fix.id === 'sitemap');
      expect(sitemap?.tabs.map((tab) => tab.href)).toContain(
        '/report/sample/shopify-store/webflow#fix-sitemap',
      );
    });
  });

  it('shows no snippet for a fix without a version for the shown platform', async () => {
    const view = await buildReportView(
      shopifyReport({
        checks: {
          'read.metadata-in-head': {
            status: 'fail',
            fixIds: ['next-metadata-in-head'],
          },
        },
      }),
      options(),
    );

    const fix = fixes(view).find((item) => item.id === 'next-metadata-in-head');
    expect(fix?.snippet).toBeNull();
    expect(fix?.platformName).toBe('Shopify');
    expect(fix?.tabs.map((tab) => tab.platform)).toEqual(['nextjs']);
    expect(fix?.tabs[0]).toMatchObject({
      label: 'Next.js',
      current: false,
      detected: false,
    });
  });

  describe('the HTML door (Review Focus 3)', () => {
    it("holds only the highlighter's HTML, beside the snippets' own code", async () => {
      const report = shopifyReport({ checks: PATCH });
      const offered = registry.fixesForReport(report);

      const view = await buildReportView(report, options());

      const codes = highlighted(view);
      expect(codes.length).toBeGreaterThan(0);
      for (const code of codes) {
        expect(code.html).toBe(`<pre data-lang="${code.lang}"></pre>`);
      }
      for (const fix of fixes(view)) {
        const snippet = offered.find((item) => item.fix.id === fix.id)?.fix
          .snippets.shopify;
        if (fix.snippet === null || snippet === undefined) {
          expect(fix.snippet).toBeNull();
          expect(snippet).toBeUndefined();
        } else if (fix.snippet.kind === 'code') {
          expect(fix.snippet.code.code).toBe(snippet.code);
        } else {
          expect(fix.snippet.blocks.map((block) => block.code)).toEqual(
            parseInstructions(snippet.code).blocks.map((block) => block.code),
          );
        }
      }
    });

    it('resolves with the escaped fallback when the highlighter rejects', async () => {
      const view = await buildReportView(
        shopifyReport({ checks: PATCH }),
        options({ highlight: rejecting }),
      );

      const codes = highlighted(view);
      expect(codes.length).toBeGreaterThan(0);
      for (const code of codes) {
        expect(code.html).toMatch(
          /^<pre class="shiki botside" tabindex="0"><code>[^]*<\/code><\/pre>$/,
        );
        expect(load(code.html, null, false).text()).toBe(code.code);
      }
    });

    it('keeps hostile text inert with the real highlighter', async () => {
      const report = makeReport({
        fixContext: hostileContext(),
        checks: PATCH,
      });
      report.url = HOSTILE;
      report.host = HOSTILE;
      for (const item of report.checks) {
        item.summary = HOSTILE;
        item.details = [{ label: HOSTILE, value: HOSTILE }];
      }

      const view = await buildReportView(report, {
        mode: 'live',
        platform: null,
        tabHref: liveTabHref(report.url),
        siteUrl: SITE,
      });

      expect(view.href).toBeNull();
      expect(view.url).toBe(HOSTILE);
      expect(view.fixList[0].summary).toBe(HOSTILE);
      const codes = highlighted(view);
      expect(codes.length).toBeGreaterThan(0);
      for (const code of codes) {
        const $ = load(code.html, null, false);
        expect($('script')).toHaveLength(0);
        expect($.text()).toBe(code.code);
      }
    });
  });

  describe('score', () => {
    it("gives an assessable report's own numbers", async () => {
      const report = makeReport();

      const { score } = await buildReportView(report, options());

      expect(score).toStrictEqual({
        assessable: true,
        score: report.score.score,
        reach: report.score.groups.reach,
        read: report.score.groups.read,
        capNote: null,
        assessed: report.score.assessed,
        total: report.score.total,
      });
    });

    it('says why a capped score is capped', async () => {
      const report = makeReport();
      report.score.capped = true;

      const { score } = await buildReportView(report, options());

      expect(score).toMatchObject({
        assessable: true,
        capNote: `A failed critical check caps the score at ${POLICY.criticalCap}.`,
      });
    });

    it('gives the reason when the page could not be assessed', async () => {
      const report = makeReport({
        snapshot: { page: { result: failFetch('dns') } },
      });

      const { score } = await buildReportView(report, options());

      expect(report.score.assessable).toBe(false);
      expect(score).toStrictEqual({
        assessable: false,
        reason: report.score.reason,
        assessed: report.score.assessed,
        total: report.score.total,
      });
    });
  });

  describe('googleVerdict', () => {
    const verdict = async (
      status: CheckOutcome['status'],
      product: AuditReport['fixContext']['product'],
    ) => {
      const report = makeReport({
        checks: { 'google.product-listing': { status } },
      });
      report.fixContext.product = product;
      return (await buildReportView(report, options())).googleVerdict;
    };
    const PRODUCT = {
      missingRequired: ['offers.price', 'single Offer'],
      missingRecommended: ['brand', 'a name of its own'],
    };

    it('is eligible when the required properties pass', async () => {
      expect(await verdict('pass', null)).toStrictEqual({
        state: 'eligible',
        label:
          'Eligible for Google merchant listings: every required property is present.',
        missingRequired: [],
        missingRecommended: [],
      });
    });

    it('is not eligible when they fail, and names the gaps by label', async () => {
      expect(await verdict('fail', PRODUCT)).toStrictEqual({
        state: 'not-eligible',
        label: 'Not eligible for Google merchant listings yet.',
        missingRequired: [
          'Price above zero',
          'A single offer, not a price range',
        ],
        missingRecommended: ['Brand', 'a name of its own'],
      });
    });

    it('lists no gaps when it could not be assessed and no product was read', async () => {
      expect(await verdict('unknown', null)).toStrictEqual({
        state: 'not-assessed',
        label: 'Could not be assessed.',
        missingRequired: [],
        missingRecommended: [],
      });
    });

    it('does not apply off product pages', async () => {
      expect(await verdict('na', null)).toMatchObject({
        state: 'not-applicable',
        label: 'Merchant listings apply to product pages.',
      });
    });

    it.each(['unknown', 'warn', 'info'] as const)(
      'could not be assessed when the check is %s',
      async (status) => {
        expect(await verdict(status, PRODUCT)).toStrictEqual({
          state: 'not-assessed',
          label: 'Could not be assessed.',
          missingRequired: [
            'Price above zero',
            'A single offer, not a price range',
          ],
          missingRecommended: ['Brand', 'a name of its own'],
        });
      },
    );
  });

  describe('actions', () => {
    it('offers all four on a live report', async () => {
      const report = makeReport();

      const { actions } = await buildReportView(report, options());

      expect(actions).toStrictEqual({
        rescan: { url: report.url, platform: null },
        rescanWait: null,
        markdownHref: exportPath(report.url, null),
        email: clientEmail(report, { platform: 'html', siteUrl: SITE }),
      });
    });

    it('says when a re-scan is possible', async () => {
      const view = await buildReportView(
        makeReport(),
        options({ rescanWaitSeconds: 30 }),
      );
      const now = await buildReportView(
        makeReport(),
        options({ rescanWaitSeconds: 0 }),
      );

      expect(view.actions.rescanWait).toBe('You can re-scan in 30 seconds.');
      expect(now.actions.rescanWait).toBeNull();
    });

    it('offers none on a sample', async () => {
      const view = await buildReportView(
        makeReport(),
        options({ mode: 'sample', rescanWaitSeconds: 30 }),
      );

      expect(view.mode).toBe('sample');
      expect(view.actions).toStrictEqual({
        rescan: null,
        rescanWait: null,
        markdownHref: null,
        email: null,
      });
    });
  });

  describe('a check view', () => {
    it('carries the note of the platform that handles it', async () => {
      const handled = { 'agents.discovery-files': { handledByPlatform: true } };
      const shopify = await buildReportView(
        shopifyReport({ checks: handled }),
        options(),
      );
      const html = await buildReportView(
        makeReport({ checks: handled }),
        options(),
      );

      const note = PLATFORM_MANAGED.shopify.find(
        (item) => item.checkId === 'agents.discovery-files',
      )?.note;
      expect(note).toBeDefined();
      expect(check(shopify, 'agents.discovery-files').managedNote).toBe(note);
      expect(check(html, 'agents.discovery-files').managedNote).toBeNull();
      expect(check(shopify, 'reach.sitemap').managedNote).toBeNull();
    });

    it('says which page it was checked on', async () => {
      const view = await buildReportView(
        makeReport({
          checks: {
            'read.key-facts': { page: 'sample-product' },
            'reach.robots-ai': { page: 'site' },
            'reach.fetch': { page: 'input' },
            'read.raw-text': { page: undefined },
          },
        }),
        options(),
      );

      expect(check(view, 'read.key-facts').appliesTo).toBe(
        'Checked on the sampled product page.',
      );
      expect(check(view, 'reach.robots-ai').appliesTo).toBe(
        'Checked for the whole site.',
      );
      expect(check(view, 'reach.fetch').appliesTo).toBeNull();
      expect(check(view, 'read.raw-text').appliesTo).toBeNull();
    });

    it('cites the sources it knows, and labels the rest of the check', async () => {
      const report = makeReport();
      const robots = report.checks.find(
        (item) => item.id === 'reach.robots-ai',
      );
      if (robots === undefined) throw new Error('no robots check');
      robots.evidence.sourceIds = [
        'rfc9309',
        'not-a-source' as (typeof robots.evidence.sourceIds)[number],
      ];
      robots.details = [{ label: 'Blocked', value: 'GPTBot', status: 'fail' }];

      const view = await buildReportView(report, options());

      const item = check(view, 'reach.robots-ai');
      expect(item.sources.map((source) => source.id)).toEqual(['rfc9309']);
      expect(item.sources[0]).toMatchObject({
        title: expect.any(String),
        url: expect.stringMatching(/^https:\/\//),
        searchLevel: expect.any(Boolean),
      });
      expect(item).toMatchObject({
        anchor: 'check-reach-robots-ai',
        title: robots.title,
        status: robots.status,
        summary: robots.summary,
        details: [{ label: 'Blocked', value: 'GPTBot', status: 'fail' }],
        docsHref: '/checks/reach.robots-ai',
        evidence: {
          level: robots.evidence.level,
          scope: robots.evidence.scope,
        },
      });
      expect(item.statusLabel).not.toBe('');
      expect(item.evidence.label).toBe(robots.evidence.level.toUpperCase());
      expect(item.weightNote).not.toBe('');
    });
  });

  describe('when building fails', () => {
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('logs the failure and resolves a view without fixes', async () => {
      vi.mocked(registry.fixesForReport).mockImplementationOnce(() => {
        throw new Error('generator exploded');
      });

      const view = await buildReportView(
        makeReport({ checks: PATCH }),
        options(),
      );

      expect(checks(view)).toHaveLength(18);
      expect(fixes(view)).toEqual([]);
      expect(checks(view).flatMap((item) => item.fixRefs)).toEqual([]);
      expect(console.error).toHaveBeenCalledOnce();
      expect(
        JSON.parse(String(vi.mocked(console.error).mock.calls[0][0])),
      ).toMatchObject({ event: 'view-failed', message: 'generator exploded' });
    });

    it('logs both failures and rejects for a structurally broken report', async () => {
      const report = makeReport();
      (report as { detection: unknown }).detection = undefined;

      await expect(buildReportView(report, options())).rejects.toThrow(
        TypeError,
      );
      expect(console.error).toHaveBeenCalledTimes(2);
      for (const [line] of vi.mocked(console.error).mock.calls) {
        expect(JSON.parse(String(line))).toMatchObject({
          event: 'view-failed',
        });
      }
    });
  });
});

describe('fetchRowView', () => {
  const summary = (patch: Partial<FetchSummary>): FetchSummary => ({
    id: 'llms',
    url: 'https://healthy.example/llms.txt',
    status: 200,
    code: null,
    ms: 1500,
    bytes: 2048,
    ...patch,
  });

  it('says why a product page read for the sample was not used', () => {
    const product = (use: FetchSummary['use'], status: number) =>
      fetchRowView(
        'productPage',
        summary({
          id: 'productPage',
          url: 'https://shop.example/products/hidden-bundle',
          status,
          use,
        }),
      );
    expect(product('passed-over-noindex', 200)).toMatchObject({
      label: 'Sampled product page (passed over: noindex)',
      state: 'done',
      outcome: 'HTTP 200',
    });
    expect(product('not-used-unreadable', 404)).toMatchObject({
      label: 'Sampled product page (not used: could not be read)',
      outcome: 'HTTP 404',
    });
    expect(product(undefined, 200).label).toBe('Sampled product page');
  });

  it('waits for a pending fetch', () => {
    expect(fetchRowView('robots', 'pending')).toStrictEqual({
      id: 'robots',
      label: 'robots.txt',
      state: 'pending',
      url: null,
      outcome: 'waiting',
      time: null,
      size: null,
    });
  });

  it('skips a fetch the site did not need', () => {
    expect(fetchRowView('agentsMd', null)).toStrictEqual({
      id: 'agentsMd',
      label: 'agents.md',
      state: 'skipped',
      url: null,
      outcome: 'not needed for this site',
      time: null,
      size: null,
    });
  });

  it('shows the status, time and size of an answered fetch', () => {
    expect(
      fetchRowView('llms', summary({ status: 404, ms: 12, bytes: 9 })),
    ).toStrictEqual({
      id: 'llms',
      label: 'llms.txt',
      state: 'done',
      url: 'https://healthy.example/llms.txt',
      outcome: 'HTTP 404',
      time: '12 ms',
      size: '9 B',
    });
    expect(fetchRowView('llms', summary({}))).toMatchObject({
      outcome: 'HTTP 200',
      time: '1.5 s',
      size: '2.0 KB',
    });
  });

  it.each([
    ['robots-disallowed', 'not fetched: robots.txt disallows it'],
    ['budget-exceeded', 'skipped: the scan ran out of budget'],
  ] as const)('skips a fetch never sent because of %s', (code, outcome) => {
    expect(
      fetchRowView('llms', summary({ status: null, code, ms: 0, bytes: null })),
    ).toStrictEqual({
      id: 'llms',
      label: 'llms.txt',
      state: 'skipped',
      url: 'https://healthy.example/llms.txt',
      outcome,
      time: null,
      size: null,
    });
  });

  it.each([
    ['robots-disallowed', 'stopped: a redirect led where robots.txt disallows'],
    ['budget-exceeded', 'cut short: the scan ran out of time'],
  ] as const)(
    'counts a sent fetch that %s stopped as failed',
    (code, outcome) => {
      expect(
        fetchRowView(
          'llms',
          summary({ status: null, code, ms: 120, bytes: null }),
        ),
      ).toStrictEqual({
        id: 'llms',
        label: 'llms.txt',
        state: 'failed',
        url: 'https://healthy.example/llms.txt',
        outcome,
        time: '120 ms',
        size: null,
      });
    },
  );

  it('shows a failed fetch by its label, with its status when it has one', () => {
    expect(
      fetchRowView(
        'llms',
        summary({ status: null, code: 'timeout', ms: 8000, bytes: null }),
      ),
    ).toStrictEqual({
      id: 'llms',
      label: 'llms.txt',
      state: 'failed',
      url: 'https://healthy.example/llms.txt',
      outcome: 'timed out',
      time: '8.0 s',
      size: null,
    });
    expect(
      fetchRowView('page', summary({ status: 415, code: 'bad-content-type' })),
    ).toMatchObject({
      state: 'failed',
      outcome: 'not read: unsupported file type (HTTP 415)',
    });
  });
});

describe('liveTabHref and sampleTabHref', () => {
  it('leave out the platform for the detected one', () => {
    const live = liveTabHref('https://a.example/');
    const sample = sampleTabHref('webflow-site');

    expect(live('shopify', true)).toBe(reportPath('https://a.example/'));
    expect(live('webflow', false)).toBe(
      reportPath('https://a.example/', { platform: 'webflow' }),
    );
    expect(sample('webflow', true)).toBe('/report/sample/webflow-site');
    expect(sample('html', false)).toBe('/report/sample/webflow-site/html');
  });
});
