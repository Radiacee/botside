import { isSelfScan, normalizeInput } from '../fetch/url-policy';
import { logFailure } from '../log';
import { buildReport } from '../report/build-report';
import type {
  AuditErrorCode,
  AuditInput,
  AuditReport,
  AuditResult,
  CheckOutcome,
  CheckResult,
  CollectionPlan,
  SafeFetch,
  Snapshot,
} from '../types';
import { collect } from './collect';
import { CHECKS } from './registry';
import { scoreChecks } from './score';

export interface AuditDeps {
  fetch: SafeFetch;
  selfOrigins: readonly string[]; // Botside's own origins, whose report page and API it refuses to scan
  region?: string | null; // where the audit runs, for the report; default null
  now?: () => Date; // the clock for `fetchedAt`; default `new Date()`
}

type AuditError = { code: AuditErrorCode; message: string };

/**
 * An audit's result and, for an `internal` error, the failure behind it as `errorText` gives
 * it, for the server's log only: never put it in a response.
 */
export interface AuditOutcome {
  result: AuditResult;
  cause?: string;
}

export type StartedAudit =
  | {
      ok: true;
      input: AuditInput;
      plan: CollectionPlan;
      report: Promise<AuditReport>;
    }
  | { ok: false; error: AuditError };

const COULD_NOT_RUN: CheckOutcome = {
  status: 'unknown',
  summary: 'This check could not run.',
};
const SELF_SCAN = 'Botside does not audit its own report pages or API.';
const INTERNAL = 'The audit could not be completed.';

/**
 * Starts an audit of what a user typed. The input is checked at once: a URL the URL policy
 * refuses is `invalid-url` or `blocked-url`, and Botside's own report page or API is
 * `self-scan`; nothing is fetched for either. Otherwise collection starts at once, and the
 * report follows from its snapshot: every check, the score, then the report. The report
 * never rejects: collection never fails, a check that throws becomes `unknown`, and scoring
 * and the report builder only read what the snapshot and the results hold.
 */
export function startAudit(rawUrl: string, deps: AuditDeps): StartedAudit {
  const verdict = normalizeInput(rawUrl);
  if (!verdict.ok) {
    return auditError(
      verdict.code,
      `This URL cannot be audited (${verdict.reason}).`,
    );
  }
  const { url } = verdict;
  if (isSelfScan(url, deps.selfOrigins)) {
    return auditError('self-scan', SELF_SCAN);
  }

  const input: AuditInput = {
    raw: rawUrl,
    url: verdict.normalized,
    origin: url.origin,
    host: url.host,
    pathAndQuery: `${url.pathname}${url.search}`,
  };
  const plan = collect(input, { fetch: deps.fetch, now: deps.now });
  const region = deps.region ?? null;
  const report = plan.snapshot.then((snapshot) => {
    const results = runChecks(snapshot);
    return buildReport(snapshot, results, scoreChecks(results), { region });
  });
  return { ok: true, input, plan, report };
}

/**
 * The whole audit as one result: the report, or why the URL was refused. It never rejects:
 * an audit that breaks all the same, which only a broken collaborator can cause, is an
 * `internal` error that names no cause, and the cause is logged (see `runAuditWithCause`).
 */
export async function runAudit(
  rawUrl: string,
  deps: AuditDeps,
): Promise<AuditResult> {
  return (await runAuditWithCause(rawUrl, deps)).result;
}

/**
 * `runAudit`, with the cause of an `internal` error beside the result, for a caller that
 * logs it too. The cause is also logged here, as one JSON line (`audit-failed`).
 */
export async function runAuditWithCause(
  rawUrl: string,
  deps: AuditDeps,
): Promise<AuditOutcome> {
  try {
    const started = startAudit(rawUrl, deps);
    if (!started.ok) return { result: started };
    return { result: { ok: true, report: await started.report } };
  } catch (error) {
    const cause = logFailure('audit-failed', error);
    return { result: auditError('internal', INTERNAL), cause };
  }
}

/**
 * Every check's result on the snapshot, in `CHECK_IDS` order. Checks never throw by
 * contract; one that does all the same is `unknown`, the failure is logged as one JSON
 * line (`check-failed`, with the check's id), and the others still run.
 */
export function runChecks(s: Snapshot): CheckResult[] {
  return CHECKS.map((check) => {
    let outcome: CheckOutcome;
    try {
      outcome = check.run(s);
    } catch (error) {
      logFailure('check-failed', error, { check: check.id });
      outcome = COULD_NOT_RUN;
    }
    const { id, group, title, evidence, weight } = check;
    return { ...outcome, id, group, title, evidence, weight };
  });
}

function auditError(
  code: AuditErrorCode,
  message: string,
): { ok: false; error: AuditError } {
  return { ok: false, error: { code, message } };
}
