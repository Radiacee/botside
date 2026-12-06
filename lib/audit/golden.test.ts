import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { CHECK_IDS, type CheckId, type Platform } from '@/lib/ids';
import type { AuditReport, AuditResult, SafeFetch, Status } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { runAudit } from './run-audit';

/*
 * The whole engine against the fixture sites: every check's status on every golden site.
 * When a cell disagrees with the engine, the site's design intent (the fixture sites table
 * of the M1 plan) decides: fix the fixture or the check, never the expectation.
 */

// The golden sites, in the column order of GOLDEN.
const SITES = [
  'tidewater',
  'lumen',
  'northlight',
  'fernhill',
  'loopcart',
  'guarded',
  'staging',
  'closed',
  'brightside',
  'streamed',
  'flaky',
  'catchall',
] as const;
type Site = (typeof SITES)[number];

const LETTERS: Readonly<Record<string, Status>> = {
  P: 'pass',
  W: 'warn',
  F: 'fail',
  I: 'info',
  N: 'na',
  U: 'unknown',
};

// One letter per site, in SITES order: P pass · W warn · F fail · I info · N na · U unknown.
// prettier-ignore
const GOLDEN: Readonly<Record<CheckId, string>> = {
  //                            tid lum nor fer loo gua sta clo bri str fla cat
  'reach.fetch':                'P   P   P   P   P   W   P   U   P   P   U   P',
  'reach.robots-ai':            'P   W   P   P   P   P   P   F   P   P   F   P',
  'reach.indexability':         'P   P   P   P   P   U   F   U   P   P   U   P',
  'reach.sitemap':              'P   P   P   P   W   U   P   U   P   P   U   W',
  'reach.redirects-canonical':  'P   P   P   P   P   U   P   U   P   P   U   P',
  'reach.content-signals':      'I   I   I   I   I   I   I   I   I   I   U   I',
  'read.raw-text':              'P   P   P   P   F   U   P   U   P   P   U   P',
  'read.key-facts':             'W   W   N   P   N   U   N   U   P   N   U   N',
  'read.reviews-visible':       'N   W   N   N   N   U   N   U   P   N   U   N',
  'read.metadata-in-head':      'P   P   W   P   W   U   P   U   P   W   U   P',
  'read.semantic-html':         'P   W   P   P   W   U   P   U   P   P   U   P',
  'google.jsonld-valid':        'P   P   I   P   I   U   I   U   P   I   U   I',
  'google.product-listing':     'P   P   N   P   N   U   N   U   P   N   U   N',
  'google.product-recommended': 'W   W   N   W   N   U   N   U   P   N   U   N',
  'google.organization':        'W   N   W   N   W   U   W   U   N   W   U   W',
  'agents.ucp-profile':         'I   I   N   I   N   U   N   U   I   N   U   N',
  'agents.discovery-files':     'I   I   I   I   I   U   I   U   I   I   U   I',
  'agents.markdown-negotiation':'I   I   I   I   I   U   I   U   I   I   U   I',
};

const PLATFORMS: Readonly<Record<Site, Platform>> = {
  tidewater: 'shopify',
  lumen: 'shopify',
  northlight: 'webflow',
  fernhill: 'wordpress',
  loopcart: 'html',
  guarded: 'html',
  staging: 'html',
  closed: 'html',
  brightside: 'html',
  streamed: 'nextjs',
  flaky: 'html',
  catchall: 'html',
};

const NOT_ASSESSABLE: readonly Site[] = ['guarded', 'closed', 'flaky'];
const CAPPED: readonly Site[] = ['loopcart', 'staging'];

/** The golden status of every check on `site`. */
function golden(site: Site): Record<CheckId, Status> {
  const column = SITES.indexOf(site);
  return Object.fromEntries(
    CHECK_IDS.map((id) => [id, LETTERS[GOLDEN[id].split(/\s+/)[column]]]),
  ) as Record<CheckId, Status>;
}

function statuses(report: AuditReport): Record<string, Status> {
  return Object.fromEntries(report.checks.map((c) => [c.id, c.status]));
}

let server: FixtureServer;
let fetch: SafeFetch;
const audits = new Map<string, Promise<AuditResult>>();

beforeAll(async () => {
  server = await startFixtureServer({ sites: [...SITES, 'hostile'] });
  fetch = createFixtureFetch(server);
});
afterAll(() => server.close());

/** The audit of a fixture site's entry page through its public origin, run once. */
function auditOf(slug: string): Promise<AuditResult> {
  let audit = audits.get(slug);
  if (audit === undefined) {
    const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
    if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
    audit = runAudit(`${site.publicOrigin}${site.entryPath}`, {
      fetch,
      selfOrigins: ['https://botside.example'],
    });
    audits.set(slug, audit);
  }
  return audit;
}

async function reportOf(slug: string): Promise<AuditReport> {
  const result = await auditOf(slug);
  if (!result.ok) throw new Error(`${slug}: ${result.error.code}`);
  return result.report;
}

describe('the golden table', () => {
  it('has a status for every check on every site', () => {
    for (const id of CHECK_IDS) {
      const letters = GOLDEN[id].split(/\s+/);
      expect(letters, id).toHaveLength(SITES.length);
      for (const letter of letters) expect(LETTERS, id).toHaveProperty(letter);
    }
  });
});

describe.each(SITES)('runAudit on %s', (site) => {
  it('gives every check its golden status', async () => {
    expect(statuses(await reportOf(site))).toEqual(golden(site));
  });

  it('detects the platform', async () => {
    expect((await reportOf(site)).detection.platform).toBe(PLATFORMS[site]);
  });

  it(`is ${NOT_ASSESSABLE.includes(site) ? 'not ' : ''}assessable`, async () => {
    const { score } = await reportOf(site);
    expect(score.assessable).toBe(!NOT_ASSESSABLE.includes(site));
  });

  it(`is ${CAPPED.includes(site) ? '' : 'not '}capped`, async () => {
    const { score } = await reportOf(site);
    expect(score.capped).toBe(CAPPED.includes(site));
  });
});

describe('runAudit on the golden sites', () => {
  it('samples the product page of a Shopify store home page', async () => {
    const report = await reportOf('tidewater');
    expect(report.samplePage).toBe(
      'https://tidewater.example/products/ethiopia-guji-250g',
    );
  });

  it("names the bots lumen's robots.txt blocks in the fix context", async () => {
    const { robots } = (await reportOf('lumen')).fixContext;
    expect(robots.blockedSearch).toEqual(['PerplexityBot']);
    expect(robots.blockedTraining).toEqual(
      expect.arrayContaining(['GPTBot', 'ClaudeBot']),
    );
  });

  it("tells the fix context that Shopify's default robots.txt blocks the policies", async () => {
    const { robots } = (await reportOf('tidewater')).fixContext;
    expect(robots.policiesBlocked).toBe(true);
  });
});

describe('runAudit on a site whose domain name does not resolve', () => {
  // The test setup's lookup finds no address for a host outside the fixture map.
  it('fails reach.fetch for the site, requests nothing after robots.txt, and does not blame robots.txt', async () => {
    const requested: string[] = [];
    const result = await runAudit('https://unreachable.example/', {
      fetch: (url, options) => {
        requested.push(url);
        return fetch(url, options);
      },
      selfOrigins: ['https://botside.example'],
    });
    if (!result.ok) throw new Error(result.error.code);
    const checks = new Map(result.report.checks.map((c) => [c.id, c]));

    expect(requested).toEqual(['https://unreachable.example/robots.txt']);
    expect(statuses(result.report)).toMatchObject({
      'reach.fetch': 'fail',
      'reach.robots-ai': 'unknown',
      'read.raw-text': 'unknown',
    });
    expect(checks.get('reach.fetch')?.summary).toBe(
      "The site's domain name could not be found, so crawlers cannot reach the page.",
    );
    expect(checks.get('reach.robots-ai')?.summary).toMatch(
      /^The site could not be reached/,
    );
    expect(checks.get('read.raw-text')?.summary).toBe(
      'We could not read this page because the site could not be reached (its domain name could not be found), so we could not check how much of its text is in the HTML.',
    );
    expect(result.report.score.assessable).toBe(false);
  });
});

describe('runAudit on the hostile site', () => {
  it('resolves with a report', async () => {
    expect((await auditOf('hostile')).ok).toBe(true);
  });

  it('fails the JSON-LD check for the block the raw </script> breaks', async () => {
    const report = await reportOf('hostile');
    expect(statuses(report)['google.jsonld-valid']).toBe('fail');
  });

  it('builds a report that survives a JSON round trip unchanged', async () => {
    const report = await reportOf('hostile');
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});
