import { problem } from '@/lib/http/problem';
import { errorText } from '@/lib/log';
import { callerFrom, isCrossSite, type Refusal } from '@/lib/server/admission';
import { auditForCaller } from '@/lib/server/audit';
import { getRuntime } from '@/lib/server/runtime';
import { BOT_TOKEN } from '@/lib/site';
import type { AuditReport } from '@/lib/types';
import { readJsonBody } from '@/app/api/_lib/request';

export const maxDuration = 60;

/**
 * `POST /api/audit` with the JSON body `{ "url": string }`. It answers
 * `200 { ok: true, report }` from the report cache when that holds the URL, which uses no
 * limit, else audits the URL within the per-client and per-site scan limits and the cap on
 * audits at once. The request is checked in this order, and the first check that fails
 * answers: a cross-site browser request, the body, then the admission it shares with the MCP
 * tool `audit_site` (`auditForCaller` in `lib/server/audit.ts`): the URL policy, a scan of
 * Botside itself (its own origins and the one the request came to) or by its own bot, the
 * cache, a free audit slot, the per-client limit, the per-site limit. A request refused for
 * want of a slot uses no scan budget; one that loses the last slot to another request while
 * its limits are counted is refused all the same, and its scans count. Every refusal is an
 * RFC 9457 problem, and no answer describes an error Botside did not expect.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    return await answerAudit(request);
  } catch (error) {
    return internalError(errorText(error));
  }
}

/** Every other method: an audit is requested with POST. */
function methodNotAllowed(): Response {
  return problem(405, 'method-not-allowed', 'Request an audit with POST.', {
    headers: { Allow: 'POST' },
  });
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

async function answerAudit(request: Request): Promise<Response> {
  const caller = callerFrom(request.headers, request.url);
  if (isCrossSite(caller)) {
    return problem(
      403,
      'cross-site',
      'An audit cannot be requested from another site.',
    );
  }

  const input = await readUrl(request);
  if (typeof input !== 'string') return input;

  const answer = await auditForCaller(getRuntime(), { rawUrl: input, caller });
  switch (answer.kind) {
    case 'report':
      return reportResponse(answer.report, answer.cache);
    case 'refused':
      return refusalResponse(answer.refusal);
    case 'failed': {
      const { error, cause } = answer;
      // `internal` is the one refusal that is Botside's failure rather than the URL's.
      if (error.code === 'internal') {
        const failure = 'the audit ended with an internal error';
        return internalError(
          cause === undefined ? failure : `${failure}: ${cause}`,
        );
      }
      return problem(400, error.code, error.message);
    }
  }
}

/** The problem that answers a refusal of the shared admission. */
function refusalResponse(refusal: Refusal): Response {
  switch (refusal.code) {
    case 'invalid-url':
    case 'blocked-url':
      return problem(
        400,
        refusal.code,
        `This URL cannot be audited (${refusal.reason}).`,
      );
    case 'self-scan':
      return problem(
        400,
        'self-scan',
        refusal.reason === 'own-bot'
          ? `A request from ${BOT_TOKEN} cannot start an audit.`
          : 'Botside does not audit its own report pages or API.',
      );
    case 'busy':
      return problem(
        503,
        'busy',
        'Botside is running as many audits as it can.',
        { headers: { 'Retry-After': String(refusal.retryAfterSeconds) } },
      );
    case 'rate-limited':
      return problem(
        429,
        'rate-limited',
        refusal.scope === 'client'
          ? 'Too many audits from your address.'
          : 'Too many audits of this site.',
        { headers: { 'Retry-After': String(refusal.retryAfterSeconds) } },
      );
    case 'internal':
      return internalError('the scan limits could not be counted');
  }
}

/**
 * The `url` of the request body, or the problem that refuses the body: `415` and `413` as
 * `readJsonBody` gives them, and `400` for a body that cannot be read to its end or is not
 * UTF-8 JSON of an object with a `url` string.
 */
async function readUrl(request: Request): Promise<string | Response> {
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;
  if (!hasUrl(body.value)) {
    return problem(
      400,
      'invalid-request',
      'Send a JSON object with the URL to audit as its "url" string.',
    );
  }
  return body.value.url;
}

function hasUrl(body: unknown): body is { url: string } {
  return (
    typeof body === 'object' &&
    body !== null &&
    'url' in body &&
    typeof body.url === 'string'
  );
}

function reportResponse(report: AuditReport, cache: 'hit' | 'miss'): Response {
  return Response.json(
    { ok: true, report },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'X-Botside-Cache': cache,
      },
    },
  );
}

/**
 * The answer to a failure Botside did not expect. The failure is logged on one line, without
 * the request body (an error's text as `errorText` gives it), and the client learns nothing
 * about it.
 */
function internalError(failure: string): Response {
  // JSON escapes line breaks and control characters, so the entry stays on one line.
  console.error(`POST /api/audit failed: ${JSON.stringify(failure)}`);
  return problem(500, 'internal', 'The audit could not be completed.');
}
