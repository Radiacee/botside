// Helpers shared by the API routes: reading a request body within a limit, and a report's
// host as it may appear in a download's file name.

// A host that is safe in a file name as it stands.
const PLAIN_HOST = /^[a-z0-9.-]+$/;

/**
 * The request body as UTF-8 text, or null when it is longer than `maxBytes`: a body whose
 * `content-length` says so is not read at all, and reading stops at the first chunk past
 * `maxBytes`. The rest is left unread rather than cancelled, because cancelling closes the
 * connection before the refusal is sent. Throws when the body cannot be read or is not UTF-8.
 */
export async function readText(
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

/** The host of a report's URL for a file name, when it is plain; else `report`. */
export function fileHost(url: string): string {
  const host = URL.parse(url)?.hostname ?? '';
  return PLAIN_HOST.test(host) ? host : 'report';
}
