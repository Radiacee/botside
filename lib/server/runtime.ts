import {
  runAuditWithCause,
  type AuditDeps,
  type AuditOutcome,
} from '../audit/run-audit';
import {
  createReportCache,
  runtimeStore,
  type ReportCache,
} from '../cache/report-cache';
import { RATE } from '../config';
import { createSafeFetch, parseFixtureOrigins } from '../fetch/safe-fetch';
import { normalizeInput } from '../fetch/url-policy';
import {
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
  type RateLimiter,
} from '../http/rate-limit';
import { botUserAgent, siteUrl } from '../site';
import type { AuditReport, SafeFetch } from '../types';

/** What the routes share in one process: the fetch, the report cache and the abuse limits. */
export interface Runtime {
  fetch: SafeFetch;
  cache: ReportCache;
  limiter: RateLimiter;
  gate: ConcurrencyGate;
  region: string | null;
  /** The cached report on a URL, read from the cache only: never fetches; null for an invalid URL. */
  peek(rawUrl: string): Promise<AuditReport | null>;
  /**
   * The audit of a URL: from the cache, else run once for every caller that asks while it
   * runs. `cause` comes with an `internal` error, for the server's log only.
   */
  audit(rawUrl: string): Promise<AuditOutcome & { cache: 'hit' | 'miss' }>;
}

/**
 * A runtime configured from `env`. It fetches as BotsideBot of `siteUrl(env)`, refuses to
 * scan that site's report page and API, and reaches the fixture origins of
 * `BOTSIDE_FIXTURE_ORIGINS` only off Vercel. Reports are cached by normalised URL, and the
 * rate limits counted, in the runtime stores for each (see `runtimeStore`); `region` is
 * `VERCEL_REGION`. Tests pass their own `fetch` and `cache`, and may pass the clock audits
 * stamp reports with.
 */
export function createRuntime(
  env: Record<string, string | undefined>,
  overrides: Partial<
    Pick<Runtime, 'fetch' | 'cache'> & Pick<AuditDeps, 'now'>
  > = {},
): Runtime {
  const site = siteUrl(env);
  const fetch =
    overrides.fetch ??
    createSafeFetch({
      userAgent: botUserAgent(site),
      selfOrigins: [site],
      hostMap: parseFixtureOrigins(env),
    });
  const cache = overrides.cache ?? createReportCache(runtimeStore('reports'));
  const region = env.VERCEL_REGION || null;
  const deps: AuditDeps = {
    fetch,
    selfOrigins: [site],
    region,
    now: overrides.now,
  };
  // Audits running now, by normalised URL. An entry leaves when its audit settles.
  const inFlight = new Map<string, Promise<AuditOutcome>>();

  // One audit per URL at a time: a call for a URL that is being audited waits for that
  // audit. A report is cached before its callers get it, so a call that comes after them
  // finds it there.
  function auditOnce(url: string, rawUrl: string): Promise<AuditOutcome> {
    let running = inFlight.get(url);
    if (running === undefined) {
      running = runAuditWithCause(rawUrl, deps)
        .then(async (outcome) => {
          if (outcome.result.ok) await cache.set(url, outcome.result.report);
          return outcome;
        })
        .finally(() => inFlight.delete(url));
      inFlight.set(url, running);
    }
    return running;
  }

  return {
    fetch,
    cache,
    limiter: createRateLimiter(runtimeStore('counters')),
    gate: createConcurrencyGate(RATE.concurrency),
    region,
    async peek(rawUrl) {
      const verdict = normalizeInput(rawUrl);
      return verdict.ok ? cache.get(verdict.normalized) : null;
    },
    async audit(rawUrl) {
      const verdict = normalizeInput(rawUrl);
      // A refused URL is answered at once: nothing is fetched, and nothing cached.
      if (!verdict.ok) {
        return { ...(await runAuditWithCause(rawUrl, deps)), cache: 'miss' };
      }
      const url = verdict.normalized;
      // An audit of this URL in flight is joined before the cache is read, and again after
      // (in `auditOnce`): a read that starts before that audit caches its report may end
      // after the audit has settled and left the map.
      const running = inFlight.get(url);
      if (running !== undefined) return { ...(await running), cache: 'miss' };
      const cached = await cache.get(url);
      if (cached !== null) {
        return { result: { ok: true, report: cached }, cache: 'hit' };
      }
      return { ...(await auditOnce(url, rawUrl)), cache: 'miss' };
    },
  };
}

let shared: Runtime | undefined;

/** This process's runtime, configured from `process.env` when it is first asked for. */
export function getRuntime(): Runtime {
  shared ??= createRuntime(process.env);
  return shared;
}
