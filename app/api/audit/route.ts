import { RATE } from '@/lib/config';
import { isSelfScan, normalizeInput } from '@/lib/fetch/url-policy';
import { problem } from '@/lib/http/problem';
import { errorText } from '@/lib/log';
import { getRuntime } from '@/lib/server/runtime';
import { BOT_TOKEN, siteUrl } from '@/lib/site';
import type { AuditReport } from '@/lib/types';

export const maxDuration = 60;

// The most of a request body that is read. `{ "url": … }` with the longest URL the URL policy
// accepts fits several times over.
const MAX_BODY_BYTES = 8 * 1024;
// How long a client is asked to wait when every audit slot of this instance is taken.
const BUSY_RETRY_AFTER_SECONDS = 5;

/**
 * `POST /api/audit` with the JSON body `{ "url": string }`. It answers `200 { ok: true, report }`
 * from the report cache when that holds the URL, which uses no limit, else audits the URL
 * within the per-client and per-site scan limits and the cap on audits at once. The request
 * is checked in this order, and the first check that fails answers: a cross-site browser
 * request, the body, the URL policy, a scan of Botside itself, the cache, a free audit slot,
 * the per-client limit, the per-site limit. A request refused for want of a slot uses no
 * scan budget; one that loses the last slot to another request while its limits are counted
 * is refused all the same, and its scans count. Every refusal is an RFC 9457 problem, and no
 * answer describes an error Botside did not expect.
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
  // Browsers send Sec-Fetch-Site; other clients may leave it out.
  const fetchSite = request.headers.get('sec-fetch-site');
  if (
    fetchSite !== null &&
    fetchSite !== 'same-origin' &&
    fetchSite !== 'none'
  ) {
    return problem(
      403,
      'cross-site',
      'An audit cannot be requested from another site.',
    );
  }

  const input = await readUrl(request);
  if (typeof input !== 'string') return input;

  const verdict = normalizeInput(input);
  if (!verdict.ok) {
    return problem(
      400,
      verdict.code,
      `This URL cannot be audited (${verdict.reason}).`,
    );
  }
  const selfOrigins = [siteUrl(), new URL(request.url).origin];
  if (isSelfScan(verdict.url, selfOrigins)) {
    return problem(
      400,
      'self-scan',
      'Botside does not audit its own report pages or API.',
    );
  }
  if (request.headers.get('user-agent')?.includes(BOT_TOKEN)) {
    return problem(
      400,
      'self-scan',
      `A request from ${BOT_TOKEN} cannot start an audit.`,
    );
  }

  const runtime = getRuntime();
  const url = verdict.normalized;
  const cached = await runtime.peek(url);
  if (cached !== null) return reportResponse(cached, 'hit');
  if (runtime.gate.isFull()) return busy();

  const perClient = await runtime.limiter.hit(
    `ip:${clientIp(request.headers)}`,
    RATE.perIpScans,
    RATE.windowMs,
  );
  if (!perClient.allowed) {
    return rateLimited(
      'Too many audits from your address.',
      perClient.retryAfterSeconds,
    );
  }
  const perSite = await runtime.limiter.hit(
    `host:${verdict.url.hostname}`,
    RATE.perHostScans,
    RATE.windowMs,
  );
  if (!perSite.allowed) {
    return rateLimited(
      'Too many audits of this site.',
      perSite.retryAfterSeconds,
    );
  }

  const release = runtime.gate.tryEnter();
  if (release === null) return busy();
  try {
    const { result, cache, cause } = await runtime.audit(url);
    if (result.ok) return reportResponse(result.report, cache);
    // `internal` is the one refusal that is Botside's failure rather than the URL's.
    if (result.error.code === 'internal') {
      const failure = 'the audit ended with an internal error';
      return internalError(
        cause === undefined ? failure : `${failure}: ${cause}`,
      );
    }
    return problem(400, result.error.code, result.error.message);
  } finally {
    release();
  }
}

/**
 * The `url` of the request body, or the problem that refuses the body: `415` for a content
 * type other than `application/json` (parameters such as a charset are ignored, as RFC 8259
 * defines none), `413` for a body over `MAX_BODY_BYTES`, and `400` for a body that cannot be
 * read to its end or is not UTF-8 JSON of an object with a `url` string.
 */
async function readUrl(request: Request): Promise<string | Response> {
  const mediaType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== 'application/json') {
    return problem(
      415,
      'invalid-request',
      'Send the request body as application/json.',
    );
  }
  let body: unknown;
  try {
    const text = await readText(request, MAX_BODY_BYTES);
    if (text === null) {
      return problem(
        413,
        'invalid-request',
        `The request body is larger than ${MAX_BODY_BYTES / 1024} KB.`,
      );
    }
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!hasUrl(body)) {
    return problem(
      400,
      'invalid-request',
      'Send a JSON object with the URL to audit as its "url" string.',
    );
  }
  return body.url;
}

/**
 * The request body as UTF-8 text, or null when it is longer than `maxBytes`: a body whose
 * `content-length` says so is not read at all, and reading stops at the first chunk past
 * `maxBytes`. The rest is left unread rather than cancelled, because cancelling closes the
 * connection before the refusal is sent. Throws when the body cannot be read or is not UTF-8.
 */
async function readText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > maxBytes) return null;
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) return null;
    text += decoder.decode(value, { stream: true });
  }
}

function hasUrl(body: unknown): body is { url: string } {
  return (
    typeof body === 'object' &&
    body !== null &&
    'url' in body &&
    typeof body.url === 'string'
  );
}

/** The client's address: the first `x-forwarded-for` entry, else `x-real-ip`, else `unknown`. */
function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',', 1)[0].trim();
  return forwarded || headers.get('x-real-ip')?.trim() || 'unknown';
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

function busy(): Response {
  return problem(503, 'busy', 'Botside is running as many audits as it can.', {
    headers: { 'Retry-After': String(BUSY_RETRY_AFTER_SECONDS) },
  });
}

function rateLimited(message: string, retryAfterSeconds: number): Response {
  return problem(429, 'rate-limited', message, {
    headers: { 'Retry-After': String(retryAfterSeconds) },
  });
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
