/**
 * An RFC 9457 problem response: `application/problem+json`, never cached, of type `about:blank`,
 * with the machine-readable `code` as an extension member. `extra.headers` adds headers such as
 * `Retry-After`; they cannot change the content type or `Cache-Control`.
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
  // JSON.stringify leaves out `detail` when it is undefined.
  const body = {
    type: 'about:blank',
    status,
    code,
    title,
    detail: extra.detail,
  };
  return new Response(JSON.stringify(body), { status, headers });
}
