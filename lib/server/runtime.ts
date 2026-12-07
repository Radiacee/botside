import {
  startAudit,
  type AuditDeps,
  type AuditOutcome,
  type StartedAudit,
} from '../audit/run-audit';
import { createCatalogCache, type CatalogCache } from '../cache/catalog-cache';
import {
  createReportCache,
  runtimeStore,
  type ReportCache,
} from '../cache/report-cache';
import { createSummaryCache, type SummaryCache } from '../cache/summary-cache';
import { RATE } from '../config';
import { createSafeFetch, parseFixtureOrigins } from '../fetch/safe-fetch';
import { isSelfScan, normalizeInput } from '../fetch/url-policy';
import {
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
  type RateLimiter,
} from '../http/rate-limit';
import { FETCH_IDS, type FetchId } from '../ids';
import { logFailure } from '../log';
import { fetchSummary } from '../report/build-report';
import { botUserAgent, selfOrigins, siteUrl } from '../site';
import type {
  AuditErrorCode,
  AuditReport,
  FetchSummary,
  SafeFetch,
} from '../types';

/** An audit while it runs: each fetch's summary as it settles, then the outcome. */
export interface LiveAudit {
  url: string; // the normalised URL
  rows: Readonly<Record<FetchId, Promise<FetchSummary | null>>>; // each settles when its request does; null: the fetch does not apply
  outcome: Promise<AuditOutcome>; // never rejects; a report is cached before it resolves
}

export interface AuditOptions {
  selfOrigins?: readonly string[]; // more origins of Botside itself for this audit, such as the request's host
}

export type Started =
  | { ok: true; audit: LiveAudit; joined: boolean }
  | { ok: false; error: { code: AuditErrorCode; message: string } };

/** What the routes share in one process: the fetch, the caches and the abuse limits. */
export interface Runtime {
  fetch: SafeFetch;
  cache: ReportCache;
  catalogs: CatalogCache;
  summaries: SummaryCache;
  limiter: RateLimiter;
  gate: ConcurrencyGate;
  region: string | null;
  /** The cached report on a URL, read from the cache only: never fetches; null for an invalid URL. */
  peek(rawUrl: string): Promise<AuditReport | null>;
  /** The audit of a URL that is running now, by any spelling of the URL; else null. */
  inFlight(rawUrl: string): LiveAudit | null;
  /**
   * Starts an audit of a URL, or joins the one running for it (`joined`). It never reads the
   * cache: the caller decides whether a scan is wanted. A URL that cannot be audited is
   * refused at once, and nothing is fetched. Synchronous; never throws.
   */
  start(rawUrl: string, options?: AuditOptions): Started;
  /**
   * The audit of a URL: from the cache, else run once for every caller that asks while it
   * runs. `cause` comes with an `internal` error, for the server's log only.
   */
  audit(
    rawUrl: string,
    options?: AuditOptions,
  ): Promise<AuditOutcome & { cache: 'hit' | 'miss' }>;
}

/** `start`, with the cause of an `internal` error for `audit` to pass on. */
type Launched = Started | { ok: false; error: InternalError; cause: string };
type InternalError = { code: 'internal'; message: string };

const INTERNAL: InternalError = {
  code: 'internal',
  message: 'The audit could not be completed.',
};

/**
 * A runtime configured from `env`. It fetches as BotsideBot of `siteUrl(env)`, refuses to
 * scan the report page and API of every origin `selfOrigins(env)` names, and of the origins
 * an audit's options add, and reaches the fixture origins of `BOTSIDE_FIXTURE_ORIGINS` only
 * off Vercel. Reports, product data samples and summaries are cached in the runtime store for
 * reports, and the rate limits counted in the one for counters (see `runtimeStore`); `region`
 * is `VERCEL_REGION`. Tests pass their own fetch, stores and gate, and may pass the clock
 * audits stamp reports with.
 */
export function createRuntime(
  env: Record<string, string | undefined>,
  overrides: Partial<
    Pick<
      Runtime,
      'fetch' | 'cache' | 'catalogs' | 'summaries' | 'limiter' | 'gate'
    > &
      Pick<AuditDeps, 'now'>
  > = {},
): Runtime {
  const origins = selfOrigins(env);
  const fetch =
    overrides.fetch ??
    createSafeFetch({
      userAgent: botUserAgent(siteUrl(env)),
      selfOrigins: origins,
      hostMap: parseFixtureOrigins(env),
    });
  const cache = overrides.cache ?? createReportCache(runtimeStore('reports'));
  const region = env.VERCEL_REGION || null;
  const deps: AuditDeps = {
    fetch,
    selfOrigins: origins,
    region,
    now: overrides.now,
  };
  // Audits running now, by normalised URL. An entry leaves when its audit settles.
  const running = new Map<string, LiveAudit>();

  /** Botside's own origins for an audit with `options`: the runtime's, then the call's. */
  function originsFor(options: AuditOptions): readonly string[] {
    return options.selfOrigins === undefined
      ? deps.selfOrigins
      : [...deps.selfOrigins, ...options.selfOrigins];
  }

  /** The audit dependencies for `options`: its origins join the runtime's, on every fetch too. */
  function depsFor(options: AuditOptions): AuditDeps {
    const extra = options.selfOrigins;
    if (extra === undefined) return deps;
    return {
      ...deps,
      selfOrigins: originsFor(options),
      fetch: (url, fetchOptions) =>
        fetch(url, { ...fetchOptions, selfOrigins: extra }),
    };
  }

  /** The normalised URL, when an audit with `options` may scan it; else null. */
  function acceptedUrl(rawUrl: string, options: AuditOptions): string | null {
    const verdict = normalizeInput(rawUrl);
    return verdict.ok && !isSelfScan(verdict.url, originsFor(options))
      ? verdict.normalized
      : null;
  }

  /** The audit running for `rawUrl`, unless an audit with `options` may not scan it. */
  function joinable(rawUrl: string, options: AuditOptions): LiveAudit | null {
    const url = acceptedUrl(rawUrl, options);
    return url === null ? null : (running.get(url) ?? null);
  }

  /**
   * Follows a started audit: every fetch record becomes a summary row, and the report is
   * cached before the outcome resolves. The audit leaves `running` when its outcome settles.
   */
  function track(started: Extract<StartedAudit, { ok: true }>): LiveAudit {
    const url = started.input.url;
    const rows = Object.fromEntries(
      FETCH_IDS.map((id) => [
        id,
        started.plan.tasks[id].then(
          (record) => (record === null ? null : fetchSummary(record)),
          () => null,
        ),
      ]),
    ) as Record<FetchId, Promise<FetchSummary | null>>;
    const settled = (async (): Promise<AuditOutcome> => {
      try {
        const report = await started.report;
        await cache.set(url, report);
        return { result: { ok: true, report } };
      } catch (error) {
        const cause = logFailure('audit-failed', error);
        return { result: { ok: false, error: INTERNAL }, cause };
      }
    })();
    const audit: LiveAudit = {
      url,
      rows,
      // The audit leaves the map before anyone who waits for its outcome resumes.
      outcome: settled.then((outcome) => {
        if (running.get(url) === audit) running.delete(url);
        return outcome;
      }),
    };
    running.set(url, audit);
    return audit;
  }

  function launch(rawUrl: string, options: AuditOptions): Launched {
    try {
      const joined = joinable(rawUrl, options);
      if (joined !== null) return { ok: true, audit: joined, joined: true };
      const started = startAudit(rawUrl, depsFor(options));
      if (!started.ok) return started;
      return { ok: true, audit: track(started), joined: false };
    } catch (error) {
      const cause = logFailure('audit-failed', error);
      return { ok: false, error: INTERNAL, cause };
    }
  }

  return {
    fetch,
    cache,
    catalogs: overrides.catalogs ?? createCatalogCache(runtimeStore('reports')),
    summaries:
      overrides.summaries ?? createSummaryCache(runtimeStore('reports')),
    limiter: overrides.limiter ?? createRateLimiter(runtimeStore('counters')),
    gate:
      overrides.gate ??
      createConcurrencyGate(RATE.concurrency, RATE.perIpConcurrency),
    region,
    async peek(rawUrl) {
      const verdict = normalizeInput(rawUrl);
      return verdict.ok ? cache.get(verdict.normalized) : null;
    },
    inFlight(rawUrl) {
      const verdict = normalizeInput(rawUrl);
      return verdict.ok ? (running.get(verdict.normalized) ?? null) : null;
    },
    start(rawUrl, options = {}) {
      const launched = launch(rawUrl, options);
      return launched.ok ? launched : { ok: false, error: launched.error };
    },
    async audit(rawUrl, options = {}) {
      // An audit of this URL in flight is joined before the cache is read, and again after
      // (in `launch`): a read that starts before that audit caches its report may end after
      // the audit has settled and left the map.
      const url = acceptedUrl(rawUrl, options);
      if (url !== null) {
        const joined = running.get(url);
        if (joined !== undefined) {
          return { ...(await joined.outcome), cache: 'miss' };
        }
        const cached = await cache.get(url);
        if (cached !== null) {
          return { result: { ok: true, report: cached }, cache: 'hit' };
        }
      }
      // A refused URL is answered at once: nothing is fetched, and nothing cached.
      const launched = launch(rawUrl, options);
      if (launched.ok) {
        return { ...(await launched.audit.outcome), cache: 'miss' };
      }
      const result = { ok: false as const, error: launched.error };
      return 'cause' in launched
        ? { result, cause: launched.cause, cache: 'miss' }
        : { result, cache: 'miss' };
    },
  };
}

// The process's runtime lives on `globalThis`, not in a module variable: `next build` bundles
// every route on its own, so each route would load a copy of this module, and the report page
// and the API routes would then hold separate caches, limits and audits in flight. The cost,
// in `next dev` only: the runtime outlives edits to this file, so a changed `createRuntime`
// takes effect only after the dev server restarts.
const SHARED = Symbol.for('botside.runtime');
const holder = globalThis as typeof globalThis & { [SHARED]?: Runtime };

/** This process's runtime, configured from `process.env` when it is first asked for. */
export function getRuntime(): Runtime {
  holder[SHARED] ??= createRuntime(process.env);
  return holder[SHARED];
}
