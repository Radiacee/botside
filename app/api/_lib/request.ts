import { problem } from '@/lib/http/problem';

// Helpers shared by the API routes: reading a request body within a limit, and a report's
// host as it may appear in a download's file name.

/**
 * The most of a request body that is read by default. `{ "url": … }`, or a form with the
 * longest URL the URL policy accepts and a platform, fits several times over.
 */
export const MAX_BODY_BYTES = 8 * 1024;

const JSON_TYPE = 'application/json';
const FORM_TYPE = 'application/x-www-form-urlencoded';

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

/** The content type in lower case, without parameters such as a charset; undefined without one. */
export function mediaTypeOf(request: Request): string | undefined {
  return request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
}

/** A size in whole kilobytes (`8 KB`) when it is one, else in bytes (`1500 bytes`). */
function sizeText(bytes: number): string {
  return bytes % 1024 === 0 ? `${bytes / 1024} KB` : `${bytes} bytes`;
}

function tooLarge(maxBytes: number): Response {
  return problem(
    413,
    'invalid-request',
    `The request body is larger than ${sizeText(maxBytes)}.`,
  );
}

/**
 * The JSON body within the limit, or the problem that refuses it; `value` is undefined for a
 * body that cannot be read or parsed. `415` for a content type other than `application/json`
 * (parameters such as a charset are ignored, as RFC 8259 defines none), `413` for a body over
 * `maxBytes`. A body that cannot be read to its end, is not UTF-8 or is not JSON gives
 * `{ value: undefined }`, so that the route answers it with the sentence that names the shape
 * it wants.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<{ value: unknown } | Response> {
  if (mediaTypeOf(request) !== JSON_TYPE) {
    return problem(
      415,
      'invalid-request',
      `Send the request body as ${JSON_TYPE}.`,
    );
  }
  let text: string | null;
  try {
    text = await readText(request, maxBytes);
  } catch {
    return { value: undefined };
  }
  if (text === null) return tooLarge(maxBytes);
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { value: undefined };
  }
}

/**
 * The fields of a form body, or the problem that refuses the body: `415` for a content type
 * other than `application/x-www-form-urlencoded` (parameters such as a charset are ignored:
 * the format is UTF-8), `413` for a body over `maxBytes`, `400` for one that cannot be read to
 * its end or is not UTF-8.
 */
export async function readFormBody(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<URLSearchParams | Response> {
  if (mediaTypeOf(request) !== FORM_TYPE) {
    return problem(
      415,
      'invalid-request',
      `Send the request body as ${FORM_TYPE}.`,
    );
  }
  let text: string | null;
  try {
    text = await readText(request, maxBytes);
  } catch {
    return problem(
      400,
      'invalid-request',
      'The request body could not be read.',
    );
  }
  if (text === null) return tooLarge(maxBytes);
  return new URLSearchParams(text);
}

/** The host of a report's URL for a file name, when it is plain; else `report`. */
export function fileHost(url: string): string {
  const host = URL.parse(url)?.hostname ?? '';
  return PLAIN_HOST.test(host) ? host : 'report';
}
