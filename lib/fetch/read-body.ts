// The HTML standard looks for a <meta> charset declaration in the first 1,024 bytes.
const PRESCAN_BYTES = 1_024;
const COMMENT = /<!--[\s\S]*?-->/g;
const META_TAG = /<meta\b([^>]*)>/gi;
const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/g;
const CHARSET_PARAM = /;\s*charset\s*=\s*(?:"([^"]*)"|([^;\s]*))/i;
const CHARSET_IN_CONTENT = /charset\s*=\s*["']?([^\s"';]+)/i;

/**
 * Reads at most `maxBytes` of the decoded (decompressed) body, cancels the rest, and decodes
 * the bytes. The encoding comes from a byte order mark, else the `content-type` charset, else
 * a `<meta charset>` or `http-equiv` declaration in the first 1,024 bytes, else UTF-8. Rejects
 * when `signal` aborts.
 */
export async function readBodyCapped(
  res: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ text: string; bytes: number; truncated: boolean }> {
  const { body, truncated } = await readUpTo(res, maxBytes, signal);
  const encoding = sniffEncoding(body, res.headers.get('content-type'));
  // `stream` holds back a character that the cap cut in half instead of decoding it as U+FFFD.
  const text = new TextDecoder(encoding).decode(body, { stream: truncated });
  return { text, bytes: body.byteLength, truncated };
}

async function readUpTo(
  res: Response,
  maxBytes: number,
  signal: AbortSignal | undefined,
): Promise<{ body: Uint8Array; truncated: boolean }> {
  if (res.body === null) return { body: new Uint8Array(0), truncated: false };
  const reader = res.body.getReader();
  const cancel = () => void reader.cancel(signal?.reason).catch(() => {});
  signal?.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  let finished = false;
  let truncated = false;
  try {
    while (!finished && !truncated) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted(); // a cancelled read ends as done, so check again
      if (done) {
        finished = true;
      } else if (value.byteLength > maxBytes - size) {
        chunks.push(value.subarray(0, maxBytes - size));
        size = maxBytes;
        truncated = true;
      } else {
        chunks.push(value);
        size += value.byteLength;
      }
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (!finished) cancel(); // drops the unread rest and frees its connection
  }
  return { body: concat(chunks, size), truncated };
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sniffEncoding(body: Uint8Array, contentType: string | null): string {
  return (
    bomEncoding(body) ??
    supported(headerCharset(contentType)) ??
    metaEncoding(body.subarray(0, PRESCAN_BYTES)) ??
    'utf-8'
  );
}

function headerCharset(contentType: string | null): string | undefined {
  const match = contentType?.match(CHARSET_PARAM);
  return match?.[1] ?? match?.[2];
}

function bomEncoding(body: Uint8Array): string | null {
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return 'utf-8';
  if (body[0] === 0xfe && body[1] === 0xff) return 'utf-16be';
  if (body[0] === 0xff && body[1] === 0xfe) return 'utf-16le';
  return null;
}

/** The encoding `TextDecoder` knows by this label, or null when the label is missing or unknown. */
function supported(label: string | undefined): string | null {
  if (!label) return null;
  try {
    return new TextDecoder(label).encoding;
  } catch {
    return null;
  }
}

function metaEncoding(head: Uint8Array): string | null {
  // windows-1252 turns every byte into one character, so ASCII markup reads the same whatever the real encoding.
  const markup = new TextDecoder('windows-1252')
    .decode(head)
    .replace(COMMENT, '');
  for (const [, attributeText] of markup.matchAll(META_TAG)) {
    const attributes = parseAttributes(attributeText);
    const label =
      attributes.get('charset') ??
      (attributes.get('http-equiv')?.toLowerCase() === 'content-type'
        ? attributes.get('content')?.match(CHARSET_IN_CONTENT)?.[1]
        : undefined);
    const encoding = supported(label);
    // Markup readable as ASCII cannot be UTF-16, so the HTML standard reads such a declaration as UTF-8.
    if (encoding) return encoding.startsWith('utf-16') ? 'utf-8' : encoding;
  }
  return null;
}

function parseAttributes(text: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    if (!attributes.has(key)) {
      attributes.set(key, double ?? single ?? bare ?? '');
    }
  }
  return attributes;
}
