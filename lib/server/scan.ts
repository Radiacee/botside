import { logFailure } from '../log';
import type { AuditReport } from '../types';
import {
  isOwnNavigation,
  ownOrigins,
  rescanWaitSeconds,
  resolveTarget,
  takeSlot,
  type Caller,
  type Refusal,
} from './admission';
import type { LiveAudit, Runtime } from './runtime';

/** What the report page shows for a request. */
export type ScanDecision =
  | { kind: 'report'; report: AuditReport; rescanWaitSeconds: number | null }
  | { kind: 'scanning'; audit: LiveAudit }
  | { kind: 'ask'; url: string }
  | { kind: 'refused'; refusal: Refusal };

export interface ScanRequest {
  rawUrl: string;
  rescan: boolean;
  caller: Caller;
  now?: () => number;
  env?: Record<string, string | undefined>;
}

// The scans each runtime is admitting now, by normalised URL: from the first look for an
// audit in flight until its audit has started (or been refused). A second navigation for the
// same URL waits for that admission rather than counting a scan of its own.
const admitting = new WeakMap<Runtime, Map<string, Promise<ScanDecision>>>();

/**
 * Decides what the report page does for a request, by the first rule that fits:
 *
 * 1. the URL may not be scanned (`resolveTarget`) → `refused`;
 * 2. a report is cached, and the request is not a re-scan by the user's own navigation →
 *    `report`, with no wait;
 * 3. a report is cached, the request is a re-scan by the user's own navigation, and the
 *    re-scan cooldown since that report's scan is not over → `report`, with the wait;
 * 4. the request is not the user's own navigation → `ask` (nothing is fetched or counted);
 * 5. an audit of the URL is in flight → `scanning`, joined: no limit is counted, no slot taken;
 * 6. no slot (`takeSlot`) → `refused`;
 * 7. otherwise the audit starts → `scanning`; its slot is released when its outcome settles.
 *
 * Never rejects: a failure is logged (`scan-failed`) and refused as `internal`.
 */
export async function decideScan(
  runtime: Runtime,
  request: ScanRequest,
): Promise<ScanDecision> {
  try {
    const {
      rawUrl,
      rescan,
      caller,
      now = Date.now,
      env = process.env,
    } = request;
    const target = resolveTarget(rawUrl, caller, env);
    if (!target.ok) return refused(target.refusal);
    const own = isOwnNavigation(caller);

    const cached = await runtime.peek(target.url);
    if (cached !== null) {
      if (!(rescan && own)) {
        return { kind: 'report', report: cached, rescanWaitSeconds: null };
      }
      const wait = rescanWaitSeconds(cached.fetchedAt, now());
      if (wait > 0) {
        return { kind: 'report', report: cached, rescanWaitSeconds: wait };
      }
    }
    if (!own) return { kind: 'ask', url: target.url };

    // Every wait ends with a fresh look: after a refused admission, only the first caller to
    // resume admits a scan of its own, and the others join it.
    const admissions = admissionsOf(runtime);
    for (;;) {
      const running = runtime.inFlight(target.url);
      if (running !== null) return { kind: 'scanning', audit: running };
      const earlier = admissions.get(target.url);
      if (earlier === undefined) break;
      const decision = await earlier;
      if (decision.kind === 'scanning') return decision;
      if (admissions.get(target.url) === earlier) admissions.delete(target.url);
    }

    const admission = admit(
      runtime,
      target.url,
      target.parsed.hostname,
      caller,
      env,
    );
    admissions.set(target.url, admission);
    try {
      return await admission;
    } finally {
      if (admissions.get(target.url) === admission) {
        admissions.delete(target.url);
      }
    }
  } catch (error) {
    logFailure('scan-failed', error);
    return refused({ code: 'internal' });
  }
}

/** Rules 6 and 7: takes a slot, then starts the audit, which holds the slot until it settles. */
async function admit(
  runtime: Runtime,
  url: string,
  hostname: string,
  caller: Caller,
  env: Record<string, string | undefined>,
): Promise<ScanDecision> {
  const slot = await takeSlot(runtime, caller, hostname);
  if (!slot.ok) return refused(slot.refusal);
  const started = runtime.start(url, { selfOrigins: ownOrigins(caller, env) });
  if (!started.ok) {
    slot.release();
    return refused(
      started.error.code === 'self-scan'
        ? { code: 'self-scan', reason: 'own-pages' }
        : { code: 'internal' },
    );
  }
  // An audit that started meanwhile is joined, and a joined audit takes no slot.
  if (started.joined) slot.release();
  else void started.audit.outcome.then(slot.release, slot.release);
  return { kind: 'scanning', audit: started.audit };
}

function admissionsOf(runtime: Runtime): Map<string, Promise<ScanDecision>> {
  let admissions = admitting.get(runtime);
  if (admissions === undefined) {
    admissions = new Map();
    admitting.set(runtime, admissions);
  }
  return admissions;
}

function refused(refusal: Refusal): ScanDecision {
  return { kind: 'refused', refusal };
}
