import { STATUS_CODES } from 'node:http';

/**
 * An RFC 9457 problem response of type `about:blank`: `application/problem+json`, never cached.
 * As §4.2.1 asks for that type, the `title` member is the status's reason phrase, as Node's
 * `STATUS_CODES` gives it (`Error` for a status Node does not know). The `title` argument, a
 * sentence for people, becomes `detail`, followed by `extra.detail` after a space. `code` is a
 * machine-readable extension member. `extra.headers` adds headers such as `Retry-After`; they
 * cannot change the content type or `Cache-Control`.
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
    title: STATUS_CODES[status] ?? 'Error',
    detail: extra.detail ? `${title} ${extra.detail}` : title,
  };
  return new Response(JSON.stringify(body), { status, headers });
}
