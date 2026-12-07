import { unstable_rethrow } from 'next/navigation';
import { catalogCsv } from '@/lib/catalog/csv';
import { problem } from '@/lib/http/problem';
import { errorText } from '@/lib/log';
import { firstValue } from '@/lib/report/params';
import {
  callerFrom,
  isCrossSite,
  resolveTarget,
  type Caller,
} from '@/lib/server/admission';
import { runCatalog } from '@/lib/server/catalog';
import { getRuntime } from '@/lib/server/runtime';
import type { AuditReport } from '@/lib/types';

export const maxDuration = 60;

// The most of a request body that is read. A form with the longest URL the URL policy accepts
// and a platform fits several times over.
const MAX_BODY_BYTES = 8 * 1024;

// A host that is safe in a file name as it stands.
const PLAIN_HOST = /^[a-z0-9.-]+$/;

const FORM = 'application/x-www-form-urlencoded';

/**
 * `POST /api/catalog` with the form fields `url` and, optionally, `platform`: the report's
 * "Sample this store's product data" form. It answers `303 See Other` to the report's product
 * data section (`runCatalog` decides whether the store is sampled first and which notice the
 * report shows), or a problem: `403` for a request from another site, `415` for a body that is
 * not a form, `413` for one over `MAX_BODY_BYTES`, `400` for one without a `url`, and `400`
 * for an address that may not be scanned.
 */
export async function POST(request: Request): Promise<Response> {
  const caller = callerFrom(request.headers, request.url);
  try {
    return await answerSample(request, caller);
  } catch (error) {
    unstable_rethrow(error);
    return internalError('POST', errorText(error));
  }
}

/**
 * `GET /api/catalog?url=…`: the product data sample of a cached report as a CSV file. It
 * answers from the caches only, so it never fetches a site and counts no scan. The checks run
 * in this order: a cross-site browser request (`403`), the `url` parameter (`400`), the URL
 * policy (`400`), the report cache and the sample cache (`404` unless a sample that read the
 * store's product data is cached for the report's origin).
 */
export async function GET(request: Request): Promise<Response> {
  // Read before the try: reading the headers is what makes Next.js render this route per
  // request, and the signal it throws while prerendering must not be caught below.
  const caller = callerFrom(request.headers, request.url);
  try {
    return await answerCsv(request, caller);
  } catch (error) {
    unstable_rethrow(error);
    return internalError('GET', errorText(error));
  }
}

/** Every other method: the sample is asked for with POST and downloaded with GET. */
function methodNotAllowed(): Response {
  return problem(
    405,
    'method-not-allowed',
    'Ask for a product data sample with POST, and download it with GET.',
    { headers: { Allow: 'GET, POST' } },
  );
}

export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

async function answerSample(
  request: Request,
  caller: Caller,
): Promise<Response> {
  if (isCrossSite(caller)) {
    return problem(
      403,
      'cross-site',
      'A product data sample cannot be requested from another site.',
    );
  }
  const fields = await readForm(request);
  if (fields instanceof Response) return fields;
  const rawUrl = fields.get('url');
  if (rawUrl === null || rawUrl.trim() === '') {
    return problem(
      400,
      'invalid-request',
      'Send the address of a scanned store in the url field.',
    );
  }
  const outcome = await runCatalog(getRuntime(), {
    rawUrl,
    platform: fields.get('platform'),
    caller,
  });
  if (outcome.kind === 'problem') {
    return problem(outcome.status, outcome.code, outcome.message);
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: outcome.location,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

async function answerCsv(request: Request, caller: Caller): Promise<Response> {
  if (isCrossSite(caller)) {
    return problem(
      403,
      'cross-site',
      'A product data sample cannot be downloaded from another site.',
    );
  }
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const rawUrl = firstValue(params, 'url');
  if (rawUrl === null) {
    return problem(
      400,
      'invalid-request',
      'Name the address of a scanned store in the url parameter.',
    );
  }
  const target = resolveTarget(rawUrl, caller);
  if (!target.ok) {
    const { refusal } = target;
    return refusal.code === 'invalid-url' || refusal.code === 'blocked-url'
      ? problem(
          400,
          refusal.code,
          `This URL cannot be audited (${refusal.reason}).`,
        )
      : problem(400, 'invalid-request', 'This address has no report.');
  }
  const runtime = getRuntime();
  const report = await runtime.peek(target.url);
  const sample =
    report === null ? null : await runtime.catalogs.get(report.origin);
  if (report === null || sample === null || !sample.ok) {
    return problem(
      404,
      'not-found',
      'No product data sample is cached for this address. Ask for one on its report first.',
    );
  }
  return new Response(catalogCsv(sample), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="botside-products-${fileHost(report)}.csv"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

/**
 * The fields of a form body, or the problem that refuses the body: `415` for a content type
 * other than `application/x-www-form-urlencoded` (parameters such as a charset are ignored:
 * the format is UTF-8), `413` for a body over `MAX_BODY_BYTES`, `400` for one that cannot be
 * read to its end or is not UTF-8.
 */
async function readForm(request: Request): Promise<URLSearchParams | Response> {
  const mediaType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== FORM) {
    return problem(415, 'invalid-request', `Send the request body as ${FORM}.`);
  }
  let text: string | null;
  try {
    text = await readText(request, MAX_BODY_BYTES);
  } catch {
    return problem(
      400,
      'invalid-request',
      'The request body could not be read.',
    );
  }
  if (text === null) {
    return problem(
      413,
      'invalid-request',
      `The request body is larger than ${MAX_BODY_BYTES / 1024} KB.`,
    );
  }
  return new URLSearchParams(text);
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

/** The report's host for its file name, when it is plain; else `report`. */
function fileHost(report: AuditReport): string {
  const host = URL.parse(report.url)?.hostname ?? '';
  return PLAIN_HOST.test(host) ? host : 'report';
}

/**
 * The answer to a failure Botside did not expect, logged on one line without the request
 * body; the client learns nothing about it.
 */
function internalError(method: 'GET' | 'POST', failure: string): Response {
  // JSON escapes line breaks and control characters, so the entry stays on one line.
  console.error(`${method} /api/catalog failed: ${JSON.stringify(failure)}`);
  return problem(
    500,
    'internal',
    'The product data sample could not be answered.',
  );
}
