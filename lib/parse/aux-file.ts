import type { FetchOk, FetchResult } from '../types';

/**
 * The status rule that the sitemap, llms.txt, agents.md and UCP probes share with the
 * Markdown probe: a 2xx response is the one to read, a 404 or 410 says the file is absent,
 * and anything else (no fetch, a failed fetch, any other status) cannot tell.
 */
export function auxFileResponse(
  result: FetchResult | null,
): FetchOk | 'absent' | 'unknown' {
  if (!result?.ok) return 'unknown';
  const { status } = result;
  if (status >= 200 && status < 300) return result;
  return status === 404 || status === 410 ? 'absent' : 'unknown';
}
