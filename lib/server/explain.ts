import type { StoredSummary } from '../cache/summary-cache';
import { EXPLAIN, RATE } from '../config';
import { explainConfig } from '../explain/config';
import { explain, type ExplainModel } from '../explain/explain';
import { explainFacts } from '../explain/facts';
import type { AuditReport } from '../types';
import { resolveTarget, type Caller, type Refusal } from './admission';
import type { Runtime } from './runtime';

export type ExplainAnswer =
  | { kind: 'off' }
  | { kind: 'refused'; refusal: Refusal }
  | { kind: 'no-report'; url: string } // the normalised URL
  | { kind: 'rate-limited'; url: string; retryAfterSeconds: number }
  | {
      kind: 'summary';
      report: AuditReport;
      summary: StoredSummary;
      cache: 'hit' | 'miss';
    };

export interface ExplainRequest {
  rawUrl: string;
  caller: Caller;
  env?: Record<string, string | undefined>;
  model?: ExplainModel | null; // tests: a mock model; default: the model explainConfig(env) names
}

// The summaries being written in this process, per runtime, by report (URL and fetchedAt).
// An entry leaves when its write settles.
const WRITING = new WeakMap<Runtime, Map<string, Promise<StoredSummary>>>();

/**
 * The summary of a cached report for a caller of `POST /api/explain`. The first step that
 * fits answers:
 *
 * 1. the summary is off → `off`: nothing else is read, and no model is built;
 * 2. the URL may not be scanned (`resolveTarget`) → `refused`;
 * 3. no report is cached for it → `no-report`: the summary never scans;
 * 4. a summary of this report is cached → it, as a `hit`, with no limit counted;
 * 5. the caller is over `EXPLAIN.perIpPerWindow` in the window → `rate-limited`;
 * 6. a summary of this report is being written in this process → it once written, as a `hit`;
 * 7. otherwise the summary is written from `explainFacts(report)` alone, stored with the
 *    report's URL and fetchedAt (for a short time when a model was named and the
 *    deterministic text stood in for it, so that a later request can reach the model) and
 *    answered as a `miss`.
 *
 * It never fetches a site. May reject (a cache read that fails): the route logs it.
 */
export async function runExplain(
  runtime: Runtime,
  request: ExplainRequest,
): Promise<ExplainAnswer> {
  const { rawUrl, caller, env = process.env } = request;
  const config = explainConfig(env);
  if (!config.enabled) return { kind: 'off' };

  const target = resolveTarget(rawUrl, caller, env);
  if (!target.ok) return { kind: 'refused', refusal: target.refusal };

  const report = await runtime.peek(target.url);
  if (report === null) return { kind: 'no-report', url: target.url };

  const cached = await runtime.summaries.get(report);
  if (cached !== null) {
    return { kind: 'summary', report, summary: cached, cache: 'hit' };
  }

  const limit = await runtime.limiter.hit(
    `explain:${caller.ip}`,
    EXPLAIN.perIpPerWindow,
    RATE.windowMs,
  );
  if (!limit.allowed) {
    return {
      kind: 'rate-limited',
      url: report.url,
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  // From here to the registration below runs in one synchronous stretch, so two requests
  // can never both write the summary of one report.
  const writing = writingOf(runtime);
  const key = JSON.stringify([report.url, report.fetchedAt]);
  const pending = writing.get(key);
  if (pending !== undefined) {
    return { kind: 'summary', report, summary: await pending, cache: 'hit' };
  }
  const model =
    request.model !== undefined ? request.model : modelNamed(config.model);
  const written = write(runtime, report, model);
  writing.set(key, written);
  const leave = () => {
    if (writing.get(key) === written) writing.delete(key);
  };
  written.then(leave, leave);
  return { kind: 'summary', report, summary: await written, cache: 'miss' };
}

function writingOf(runtime: Runtime): Map<string, Promise<StoredSummary>> {
  let writing = WRITING.get(runtime);
  if (writing === undefined) {
    writing = new Map();
    WRITING.set(runtime, writing);
  }
  return writing;
}

/** The model of the AI Gateway the configuration names (a `creator/model` string), or none. */
function modelNamed(name: string | null): ExplainModel | null {
  return name === null ? null : { model: name, name };
}

async function write(
  runtime: Runtime,
  report: AuditReport,
  model: ExplainModel | null,
): Promise<StoredSummary> {
  const explanation = await explain(explainFacts(report), model);
  const summary: StoredSummary = {
    url: report.url,
    fetchedAt: report.fetchedAt,
    text: explanation.text,
    source: explanation.source,
    model: explanation.model,
  };
  const standIn = model !== null && explanation.source === 'fallback';
  await runtime.summaries.set(summary, standIn ? 'short' : 'long');
  return summary;
}
