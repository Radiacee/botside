import type { AuditErrorCode, AuditReport } from '../types';
import {
  ownOrigins,
  resolveTarget,
  takeSlot,
  type Caller,
  type Refusal,
} from './admission';
import type { Runtime } from './runtime';

export type AuditAnswer =
  | { kind: 'report'; report: AuditReport; cache: 'hit' | 'miss' }
  | { kind: 'refused'; refusal: Refusal } // the admission said no: nothing was fetched
  | {
      kind: 'failed';
      error: { code: AuditErrorCode; message: string };
      cause?: string;
    }; // the audit refused the URL, or broke

export interface AuditRequest {
  rawUrl: string;
  caller: Caller;
  env?: Record<string, string | undefined>;
}

/**
 * The audit of a URL for an API caller: POST /api/audit and the MCP tool audit_site. May
 * reject: the caller logs it.
 *
 * The one admission of both (rule A1 of Milestone 4). The first step that fits answers: the
 * URL policy, a scan of Botside itself (its own origins and the host the request came to) or
 * by its own bot (`resolveTarget`); a cached report, by any spelling of the URL, answered
 * without a fetch, a counted scan or a slot; a free slot within the per-client and per-site
 * limits (`takeSlot`); then the audit itself, whose report or error is passed on. A caller of
 * the API asks for a scan by naming the URL, so no navigation is judged. The slot is given
 * back however the audit ends; a rejection of the cache read or of the audit is passed on.
 */
export async function auditForCaller(
  runtime: Runtime,
  request: AuditRequest,
): Promise<AuditAnswer> {
  const { rawUrl, caller, env } = request;
  const target = resolveTarget(rawUrl, caller, env);
  if (!target.ok) return { kind: 'refused', refusal: target.refusal };

  const cached = await runtime.peek(target.url);
  if (cached !== null) return { kind: 'report', report: cached, cache: 'hit' };

  const slot = await takeSlot(runtime, caller, target.parsed.hostname);
  if (!slot.ok) return { kind: 'refused', refusal: slot.refusal };
  try {
    const { result, cache, cause } = await runtime.audit(target.url, {
      selfOrigins: ownOrigins(caller, env),
    });
    if (result.ok) return { kind: 'report', report: result.report, cache };
    return cause === undefined
      ? { kind: 'failed', error: result.error }
      : { kind: 'failed', error: result.error, cause };
  } finally {
    slot.release();
  }
}
