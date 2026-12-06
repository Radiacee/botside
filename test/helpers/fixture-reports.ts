import { afterAll, beforeAll } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { runAudit } from '@/lib/audit/run-audit';
import type { AuditReport, AuditResult, SafeFetch } from '@/lib/types';
import { createFixtureFetch } from './fixture-fetch';

/** The audits of fixture sites, each run once, through a fixture server the test file owns. */
export interface FixtureReports {
  fetch: SafeFetch; // the real SafeFetch through the fixture server; callable from the first test on
  auditOf(slug: string): Promise<AuditResult>; // the audit of the site's entry page through its public origin, run once per slug
  reportOf(slug: string): Promise<AuditReport>; // its report; rejects with `<slug>: <code>` when the audit was refused
}

// The Botside origin every audit of these tests refuses to scan.
const SELF_ORIGINS = ['https://botside.example'];

/**
 * Starts a fixture server for `sites` in `beforeAll` and closes it in `afterAll`, both
 * registered where this is called. `fetch` is a stable function that forwards to the server's
 * fetch, so a test file may hold it before `beforeAll` has run (and call it from its first
 * test on; a call before that rejects). `auditOf` throws `Unknown fixture site: <slug>` for a slug the manifest does not
 * have.
 */
export function useFixtureReports(sites: readonly string[]): FixtureReports {
  let server: FixtureServer | undefined;
  let serverFetch: SafeFetch | undefined;
  const audits = new Map<string, Promise<AuditResult>>();

  beforeAll(async () => {
    server = await startFixtureServer({ sites: [...sites] });
    serverFetch = createFixtureFetch(server);
  });
  afterAll(() => server?.close());

  const fetch: SafeFetch = (url, options) => {
    if (serverFetch === undefined) {
      return Promise.reject(
        new Error(
          'The fixture server has not started: call fetch from a test.',
        ),
      );
    }
    return serverFetch(url, options);
  };

  function auditOf(slug: string): Promise<AuditResult> {
    let audit = audits.get(slug);
    if (audit === undefined) {
      const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
      if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
      audit = runAudit(`${site.publicOrigin}${site.entryPath}`, {
        fetch,
        selfOrigins: SELF_ORIGINS,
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

  return { fetch, auditOf, reportOf };
}
