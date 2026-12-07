import { unstable_rethrow } from 'next/navigation';
import { explainConfig } from '@/lib/explain/config';
import { problem } from '@/lib/http/problem';
import type { Platform } from '@/lib/ids';
import { errorText } from '@/lib/log';
import { reportPath } from '@/lib/pages';
import { SUMMARY_NOTICES, refusalMessage } from '@/lib/report/labels';
import { asPlatform } from '@/lib/report/params';
import type { SummaryNotice } from '@/lib/report/view-types';
import { callerFrom, isCrossSite, type Caller } from '@/lib/server/admission';
import { runExplain, type ExplainAnswer } from '@/lib/server/explain';
import { getRuntime } from '@/lib/server/runtime';
import {
  mediaTypeOf,
  readFormBody,
  readJsonBody,
} from '@/app/api/_lib/request';

export const maxDuration = 60;

// The report's Summary section, which every redirect lands on.
const SECTION = 'summary';

/** What the request asked for, read from a JSON body or a form. */
interface Asked {
  as: 'json' | 'form';
  rawUrl: string;
  platform: Platform | null; // a form's `platform`, when it is one of the five
}

/**
 * `POST /api/explain`: the summary of a cached report, with the JSON body `{ "url": string }`
 * or the report's form (`url` and, optionally, `platform`). The checks run in this order, and
 * the first that fails answers: a cross-site browser request (`403`); the summary is off
 * (`404`, before the body is read); the body (`415` for one that is neither JSON nor a form,
 * `413` for one over 8 KB, `400` for one without a `url`); then `runExplain`. A JSON request
 * gets a `200` with the summary or a problem; a form gets `303 See Other` to the report's
 * Summary section, with a notice when no summary was written. It never fetches a site, never
 * scans and never counts a scan.
 */
export async function POST(request: Request): Promise<Response> {
  // Read before the try: reading the headers is what makes Next.js render this route per
  // request, and the signal it throws while prerendering must not be caught below.
  const caller = callerFrom(request.headers, request.url);
  try {
    return await answerExplain(request, caller);
  } catch (error) {
    unstable_rethrow(error);
    return internalError(errorText(error));
  }
}

/** Every other method: a summary is asked for with POST. */
function methodNotAllowed(): Response {
  return problem(405, 'method-not-allowed', 'Ask for a summary with POST.', {
    headers: { Allow: 'POST' },
  });
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

async function answerExplain(
  request: Request,
  caller: Caller,
): Promise<Response> {
  if (isCrossSite(caller)) {
    return problem(
      403,
      'cross-site',
      'A summary cannot be requested from another site.',
    );
  }
  if (!explainConfig().enabled) return offProblem();

  const asked = await readAsked(request);
  if (asked instanceof Response) return asked;

  const answer = await runExplain(getRuntime(), {
    rawUrl: asked.rawUrl,
    caller,
  });
  return asked.as === 'json' ? jsonAnswer(answer) : formAnswer(answer, asked);
}

function offProblem(): Response {
  return problem(
    404,
    'not-found',
    'The summary is not turned on for this deployment.',
  );
}

/**
 * The request's URL (and a form's platform) by the body's content type, or the problem that
 * refuses the body.
 */
async function readAsked(request: Request): Promise<Asked | Response> {
  const type = mediaTypeOf(request);
  if (type === 'application/json') {
    const body = await readJsonBody(request);
    if (body instanceof Response) return body;
    const { value } = body;
    if (
      typeof value !== 'object' ||
      value === null ||
      !('url' in value) ||
      typeof value.url !== 'string' ||
      value.url.trim() === ''
    ) {
      return problem(
        400,
        'invalid-request',
        'Send a JSON object with the address of a scanned page as its "url" string.',
      );
    }
    return { as: 'json', rawUrl: value.url, platform: null };
  }
  if (type === 'application/x-www-form-urlencoded') {
    const fields = await readFormBody(request);
    if (fields instanceof Response) return fields;
    const rawUrl = fields.get('url');
    if (rawUrl === null || rawUrl.trim() === '') {
      return problem(
        400,
        'invalid-request',
        'Send the address of a scanned page in the url field.',
      );
    }
    return { as: 'form', rawUrl, platform: asPlatform(fields.get('platform')) };
  }
  return problem(
    415,
    'invalid-request',
    'Send the request body as application/json or application/x-www-form-urlencoded.',
  );
}

/** The answer to a JSON request: the summary, or a problem. */
function jsonAnswer(answer: ExplainAnswer): Response {
  switch (answer.kind) {
    case 'off':
      return offProblem();
    case 'refused':
      return problem(400, answer.refusal.code, refusalMessage(answer.refusal));
    case 'no-report':
      return problem(
        404,
        'not-found',
        'No report is cached for this address. Scan it first.',
      );
    case 'rate-limited':
      return problem(429, 'rate-limited', SUMMARY_NOTICES['rate-limited'], {
        headers: { 'Retry-After': String(answer.retryAfterSeconds) },
      });
    case 'summary': {
      const { report, summary, cache } = answer;
      return Response.json(
        {
          ok: true,
          url: report.url,
          scannedAt: report.fetchedAt,
          summary: {
            text: summary.text,
            source: summary.source,
            model: summary.model,
          },
        },
        {
          headers: {
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex',
            'X-Botside-Cache': cache,
          },
        },
      );
    }
  }
}

/** The answer to a form: back to the report's Summary section, or a problem. */
function formAnswer(answer: ExplainAnswer, asked: Asked): Response {
  switch (answer.kind) {
    case 'off':
    case 'refused':
      return jsonAnswer(answer);
    case 'no-report':
      return back(answer.url, asked.platform, 'no-report');
    case 'rate-limited':
      return back(answer.url, asked.platform, 'rate-limited');
    case 'summary':
      return back(answer.report.url, asked.platform, null);
  }
}

function back(
  url: string,
  platform: Platform | null,
  notice: SummaryNotice | null,
): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: reportPath(url, { platform, summary: notice, hash: SECTION }),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

/**
 * The answer to a failure Botside did not expect, logged on one line without the request
 * body; the client learns nothing about it.
 */
function internalError(failure: string): Response {
  // JSON escapes line breaks and control characters, so the entry stays on one line.
  console.error(`POST /api/explain failed: ${JSON.stringify(failure)}`);
  return problem(500, 'internal', 'The summary could not be written.');
}
