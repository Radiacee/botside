import { unstable_rethrow } from 'next/navigation';
import { problem } from '@/lib/http/problem';
import { errorText } from '@/lib/log';
import { asPlatform, firstValue } from '@/lib/report/params';
import { toMarkdown } from '@/lib/report/to-markdown';
import {
  callerFrom,
  isCrossSite,
  resolveTarget,
  type Caller,
} from '@/lib/server/admission';
import { getRuntime } from '@/lib/server/runtime';
import { siteUrl } from '@/lib/site';
import type { AuditReport } from '@/lib/types';

// A host that is safe in a file name as it stands.
const PLAIN_HOST = /^[a-z0-9.-]+$/;

/**
 * `GET /api/export?url=…[&platform=…]`: the cached report on a URL as a Markdown file. It
 * answers from the report cache only, so it never fetches the site and counts no scan: a
 * report that is not cached is `404`. The checks run in this order: a cross-site browser
 * request (`403`), the `url` parameter (`400`), the URL policy (`400`), the cache (`404`).
 * `platform` chooses the fixes' platform when it is one of the five ids; anything else
 * leaves the detected platform.
 */
export async function GET(request: Request): Promise<Response> {
  // Read before the try: reading the headers is what makes Next.js render this route per
  // request, and the signal it throws while prerendering must not be caught below.
  const caller = callerFrom(request.headers, request.url);
  try {
    return await answerExport(request, caller);
  } catch (error) {
    unstable_rethrow(error);
    // JSON escapes line breaks and control characters, so the entry stays on one line.
    console.error(
      `GET /api/export failed: ${JSON.stringify(errorText(error))}`,
    );
    return problem(500, 'internal', 'The report could not be exported.');
  }
}

async function answerExport(
  request: Request,
  caller: Caller,
): Promise<Response> {
  if (isCrossSite(caller)) {
    return problem(
      403,
      'cross-site',
      'A report cannot be exported from another site.',
    );
  }
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const rawUrl = firstValue(params, 'url');
  if (rawUrl === null) {
    return problem(
      400,
      'invalid-request',
      'Name the address of a scanned page in the url parameter.',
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
  const report = await getRuntime().peek(target.url);
  if (report === null) {
    return problem(
      404,
      'not-found',
      'No report is cached for this address. Scan it first.',
    );
  }
  const platform = asPlatform(firstValue(params, 'platform'));
  const markdown = toMarkdown(report, {
    ...(platform === null ? {} : { platform }),
    siteUrl: siteUrl(),
  });
  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="botside-${fileHost(report)}.md"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

/** The report's host for its file name, when it is plain; else `report`. */
function fileHost(report: AuditReport): string {
  const host = URL.parse(report.url)?.hostname ?? '';
  return PLAIN_HOST.test(host) ? host : 'report';
}
