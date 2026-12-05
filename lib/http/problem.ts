/** The registered HTTP reason phrases for the statuses Botside answers with. */
const REASON_PHRASES: Partial<Record<number, string>> = {
  400: 'Bad Request',
  403: 'Forbidden',
  405: 'Method Not Allowed',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

/**
 * An RFC 9457 problem response of type `about:blank`: `application/problem+json`, never cached.
 * As §4.2.1 asks for that type, the `title` member is the status's reason phrase (`Error` for a
 * status not listed above). The `title` argument, a sentence for people, becomes `detail`,
 * followed by `extra.detail` after a space. `code` is a machine-readable extension member.
 * `extra.headers` adds headers such as `Retry-After`; they cannot change the content type or
 * `Cache-Control`.
 */
export function problem(
  status: number,
  code: string,
  title: string,
  extra: { detail?: string; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers(extra.headers);
  headers.set('content-type', 'application/problem+json');
  headers.set('cache-control', 'no-store');
  const body = {
    type: 'about:blank',
    status,
    code,
    title: REASON_PHRASES[status] ?? 'Error',
    detail: extra.detail ? `${title} ${extra.detail}` : title,
  };
  return new Response(JSON.stringify(body), { status, headers });
}
