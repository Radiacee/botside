import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { runAudit } from '@/lib/audit/run-audit';
import { FIX_IDS, PLATFORMS, type FixId } from '@/lib/ids';
import type { AuditReport, Fix, SafeFetch, Snippet } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  HOSTILE,
  HOSTILE_MARKERS,
  makeFixContext,
} from '@/test/helpers/fix-context';
import { FIX_MATRIX, contractProblems } from '@/test/helpers/fix-contract';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import {
  productDrop,
  renderLiquid,
  robotsDrops,
} from '@/test/helpers/liquid-render';
import {
  assertHtml,
  assertNextTypes,
  assertSnippet,
  runPhp,
} from '@/test/helpers/snippet-parsers';
import { FIXES, fixesForReport, generateFix } from './registry';

/*
 * The fix kit as a whole: every generator under contract, the matrix it fills, every snippet
 * parsed or rendered, and the fixes that `runAudit` reports offer on the fixture sites. When
 * a golden row disagrees, the engine and the fixtures of Milestone 1 decide.
 */

const NO_PHP = runPhp('<?php' + '\n', '1') === null;

// The plan's "Fixture facts": the fixes each fixture's report offers, in fix-list order.
const GOLDEN: Readonly<Record<string, readonly FixId[]>> = {
  tidewater: [
    'robots-unblock-policies',
    'product-jsonld',
    'organization-jsonld',
    'content-signals',
  ],
  lumen: [
    'robots-ai-rules',
    'robots-unblock-policies',
    'reviews-server-rendered',
    'semantic-html',
    'product-jsonld',
    'content-signals',
  ],
  northlight: [
    'meta-open-graph',
    'organization-jsonld',
    'content-signals',
    'agents-files',
  ],
  fernhill: ['product-jsonld', 'content-signals', 'agents-files'],
  loopcart: [
    'app-shell-ssr',
    'sitemap',
    'meta-open-graph',
    'semantic-html',
    'organization-jsonld',
    'content-signals',
    'agents-files',
  ],
  guarded: ['bot-challenge', 'content-signals'],
  staging: [
    'noindex-removal',
    'organization-jsonld',
    'content-signals',
    'agents-files',
  ],
  closed: ['robots-ai-rules', 'content-signals'],
  brightside: [],
  streamed: [
    'next-metadata-in-head',
    'organization-jsonld',
    'content-signals',
    'agents-files',
  ],
  flaky: [],
  catchall: [
    'sitemap',
    'organization-jsonld',
    'content-signals',
    'agents-files',
  ],
  hostile: ['sitemap', 'product-jsonld', 'content-signals', 'agents-files'],
};
const SITES = Object.keys(GOLDEN);

// Sample data for every Liquid snippet: the drops each one reads.
const LIQUID_DATA: Record<string, unknown> = {
  robots: robotsDrops(
    readFileSync('fixtures/sites/tidewater/public/robots.txt', 'utf8'),
  ),
  product: productDrop(),
  shop: {
    name: 'Lumen Candle Co.',
    url: 'https://store.example',
    brand: { logo: { src: 'files/logo.png', width: 800, height: 200 } },
  },
  cart: { currency: { iso_code: 'USD' } },
  request: { page_type: 'product' },
  page_title: 'Amber Glow Candle',
  page_description: 'A hand-poured soy candle.',
  canonical_url: 'https://store.example/products/amber-glow-candle',
  page_image: { src: 'files/amber-glow-candle.jpg' },
  agents: {
    store_name: 'Lumen Candle Co.',
    store_url: 'https://store.example',
    ucp_discovery_url: 'https://store.example/.well-known/ucp',
    mcp_endpoint_url: 'https://store.example/api/mcp',
    ucp_versions: ['2026-04-08'],
    currency: 'USD',
    sitemap_url: 'https://store.example/sitemap.xml',
  },
};

/** Every snippet of the fixes generated for the default context. */
function defaultSnippets(): { id: FixId; snippet: Snippet }[] {
  const ctx = makeFixContext();
  return FIXES.flatMap((fix) =>
    PLATFORMS.flatMap((platform) => {
      const snippet = fix.generate(ctx).snippets[platform];
      return snippet === undefined ? [] : [{ id: fix.id, snippet }];
    }),
  );
}

/** Every text of a fix that a reader sees. */
function texts(fix: Fix): string[] {
  return [
    fix.title,
    fix.why,
    ...Object.values(fix.snippets).flatMap((snippet) => [
      snippet.code,
      snippet.filename ?? '',
      ...snippet.caveats,
    ]),
  ];
}

describe('every generator', () => {
  it.each(FIXES.map((fix) => [fix.id, fix] as const))(
    '%s keeps the fix contract',
    (id, fix) => {
      expect(contractProblems(fix), id).toEqual([]);
    },
  );
});

describe('every snippet', () => {
  it.each(FIXES.map((fix) => [fix.id, fix] as const))(
    '%s is a fresh object on every call',
    (id, fix) => {
      const ctx = makeFixContext();
      for (const platform of PLATFORMS) {
        const first = fix.generate(ctx).snippets[platform];
        const second = fix.generate(ctx).snippets[platform];
        if (first === undefined || second === undefined) continue;
        const before = structuredClone(second);
        first.caveats.push('Changed by a caller.');
        expect(second, `${id}/${platform}`).toEqual(before);
      }
    },
  );
});

describe('the fix matrix for the default context', () => {
  const snippets = defaultSnippets();

  it('has 66 snippets: 24 of code and 42 of instructions', () => {
    expect(snippets).toHaveLength(66);
    expect(
      snippets.filter(({ snippet }) => snippet.kind === 'code'),
    ).toHaveLength(24);
    expect(
      snippets.filter(({ snippet }) => snippet.kind === 'instructions'),
    ).toHaveLength(42);
  });

  it('has code for seven fixes on Shopify and five on plain HTML', () => {
    const codeFor = (platform: 'shopify' | 'html') =>
      FIXES.filter(
        (fix) =>
          fix.generate(makeFixContext()).snippets[platform]?.kind === 'code',
      ).length;
    expect(codeFor('shopify')).toBe(7);
    expect(codeFor('html')).toBe(5);
  });

  it('gives next-metadata-in-head exactly one snippet', () => {
    const fix = generateFix('next-metadata-in-head', makeFixContext());
    expect(Object.keys(fix.snippets)).toEqual(['nextjs']);
  });

  it('type-checks every tsx snippet that names a file against Next.js', () => {
    const tsx = snippets.filter(
      ({ snippet }) => snippet.lang === 'tsx' && snippet.filename !== undefined,
    );
    expect(tsx.length).toBeGreaterThan(0);
    for (const { id, snippet } of tsx) {
      expect(
        () => assertNextTypes(snippet.code, snippet.filename ?? ''),
        id,
      ).not.toThrow();
    }
  });

  it('renders every Liquid snippet with sample data', () => {
    const liquid = snippets.filter(({ snippet }) => snippet.lang === 'liquid');
    expect(liquid).toHaveLength(7);
    for (const { id, snippet } of liquid) {
      expect(() => renderLiquid(snippet.code, LIQUID_DATA), id).not.toThrow();
    }
  });

  it.skipIf(NO_PHP)('runs every PHP snippet', () => {
    const php = snippets.filter(({ snippet }) => snippet.lang === 'php');
    expect(php).toHaveLength(4);
    for (const { id, snippet } of php) {
      expect(runPhp(snippet.code, "'ok'"), id).toBe('ok');
    }
  });
});

describe('the fixture sites', () => {
  let server: FixtureServer;
  let fetch: SafeFetch;
  const reports = new Map<string, Promise<AuditReport>>();

  beforeAll(async () => {
    server = await startFixtureServer({ sites: SITES });
    fetch = createFixtureFetch(server);
  });
  afterAll(() => server.close());

  /** The report of a fixture site's entry page through its public origin, run once. */
  function reportOf(slug: string): Promise<AuditReport> {
    let report = reports.get(slug);
    if (report === undefined) {
      const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
      if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
      report = runAudit(`${site.publicOrigin}${site.entryPath}`, {
        fetch,
        selfOrigins: ['https://botside.example'],
      }).then((result) => {
        if (!result.ok) throw new Error(`${slug}: ${result.error.code}`);
        return result.report;
      });
      reports.set(slug, report);
    }
    return report;
  }

  it('covers the ten sites that FIXTURE_CONTEXTS names', () => {
    const named = Object.keys(FIXTURE_CONTEXTS);
    expect(named).toHaveLength(10);
    expect(named.filter((slug) => !SITES.includes(slug))).toEqual([]);
  });

  describe.each(SITES)('%s', (slug) => {
    it('offers the fixes of the golden table, each for its platform', async () => {
      const report = await reportOf(slug);
      const fixes = fixesForReport(report);
      expect(fixes.map((entry) => entry.fix.id)).toEqual(GOLDEN[slug]);
      const platform = report.fixContext.platform;
      for (const { fix } of fixes) {
        if (FIX_MATRIX[fix.id][platform] === null) continue;
        expect(
          fix.snippets[platform],
          `${fix.id} on ${platform}`,
        ).toBeDefined();
      }
    });

    // Only for the ten sites that FIXTURE_CONTEXTS names.
    if (Object.hasOwn(FIXTURE_CONTEXTS, slug)) {
      it('has the fix context the unit tests use', async () => {
        const report = await reportOf(slug);
        expect(report.fixContext).toEqual(
          FIXTURE_CONTEXTS[slug as keyof typeof FIXTURE_CONTEXTS],
        );
      });
    }
  });

  describe('every fix for the hostile site', () => {
    async function hostileFixes(): Promise<Fix[]> {
      const report = await reportOf('hostile');
      return FIX_IDS.map((id) => generateFix(id, report.fixContext));
    }

    it('holds no piece of the hostile name, and every snippet parses', async () => {
      const fixes = await hostileFixes();
      expect(fixes).toHaveLength(14);
      for (const fix of fixes) {
        for (const text of texts(fix)) {
          for (const marker of HOSTILE_MARKERS) {
            expect(text, fix.id).not.toContain(marker);
          }
        }
        for (const snippet of Object.values(fix.snippets)) {
          expect(() => assertSnippet(snippet), fix.id).not.toThrow();
        }
      }
    });

    it('writes the hostile name into the HTML organization snippet as data', async () => {
      const fixes = await hostileFixes();
      const organization = fixes.find(
        (fix) => fix.id === 'organization-jsonld',
      );
      const html = organization?.snippets.html;
      if (html === undefined) throw new Error('No HTML organization snippet');
      const [graph] = assertHtml(html.code).jsonLd as {
        '@graph'?: { name?: unknown }[];
        name?: unknown;
      }[];
      const names = [graph.name, ...(graph['@graph'] ?? []).map((n) => n.name)];
      expect(names).toContain(HOSTILE);
    });

    it('stays under 100 KB as JSON', async () => {
      const fixes = await hostileFixes();
      expect(JSON.stringify(fixes).length).toBeLessThan(100 * 1024);
    });
  });
});
