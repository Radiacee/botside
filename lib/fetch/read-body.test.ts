import { describe, expect, it, vi } from 'vitest';
import { readBodyCapped } from './read-body';

const ascii = (text: string) => new TextEncoder().encode(text);

function bytes(...parts: (string | number[])[]): Uint8Array<ArrayBuffer> {
  const chunks = parts.map((part) =>
    typeof part === 'string' ? ascii(part) : Uint8Array.from(part),
  );
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function response(
  body: Uint8Array<ArrayBuffer>,
  contentType?: string,
): Response {
  return new Response(body, {
    headers: contentType ? { 'content-type': contentType } : {},
  });
}

// "日本語" in Shift_JIS.
const NIHONGO_SJIS = [0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea];

describe('readBodyCapped', () => {
  it('decodes with the charset from the content-type header', async () => {
    const res = response(
      bytes('caf', [0xe9]),
      'text/plain; charset=windows-1252',
    );

    expect(await readBodyCapped(res, 1024)).toEqual({
      text: 'café',
      bytes: 4,
      truncated: false,
    });
  });

  it('decodes with the charset from <meta charset>', async () => {
    const res = response(
      bytes(
        '<html><head><meta charset="shift_jis"></head><body>',
        NIHONGO_SJIS,
        '</body></html>',
      ),
      'text/html',
    );

    const { text } = await readBodyCapped(res, 1024);

    expect(text).toContain('日本語');
  });

  it('decodes with the charset from an http-equiv content type', async () => {
    const res = response(
      bytes(
        '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252"><p>caf',
        [0xe9],
      ),
      'text/html',
    );

    const { text } = await readBodyCapped(res, 1024);

    expect(text).toContain('café');
  });

  it('ignores a declaration inside a comment', async () => {
    const res = response(
      bytes(
        '<!-- <meta charset="shift_jis"> --><meta charset="utf-8"><p>caf',
        [0xc3, 0xa9],
      ),
      'text/html',
    );

    const { text } = await readBodyCapped(res, 1024);

    expect(text).toContain('café');
  });

  it('only looks for <meta> in the first 1,024 bytes', async () => {
    const res = response(
      bytes(' '.repeat(1_100), '<meta charset="shift_jis">', NIHONGO_SJIS),
      'text/html',
    );

    const { text } = await readBodyCapped(res, 4096);

    expect(text).not.toContain('日本語');
  });

  it('strips a UTF-8 byte order mark', async () => {
    const res = response(bytes([0xef, 0xbb, 0xbf], 'hello'), 'text/plain');

    expect((await readBodyCapped(res, 1024)).text).toBe('hello');
  });

  it('trusts a byte order mark over the content-type header', async () => {
    const res = response(
      bytes([0xef, 0xbb, 0xbf], 'caf', [0xc3, 0xa9]),
      'text/plain; charset=windows-1252',
    );

    expect((await readBodyCapped(res, 1024)).text).toBe('café');
  });

  it('falls back to UTF-8', async () => {
    const res = response(ascii('héllo'));

    expect((await readBodyCapped(res, 1024)).text).toBe('héllo');
  });

  it('reads an empty body', async () => {
    expect(await readBodyCapped(new Response(null), 1024)).toEqual({
      text: '',
      bytes: 0,
      truncated: false,
    });
  });

  it('stops an endless body at maxBytes and cancels the rest', async () => {
    const cancel = vi.fn();
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(ascii('abc'));
      },
      cancel,
    });

    const result = await readBodyCapped(new Response(endless), 10);

    expect(result).toEqual({ text: 'abcabcabca', bytes: 10, truncated: true });
    expect(cancel).toHaveBeenCalled();
  });

  it('is not truncated when the body is exactly maxBytes', async () => {
    const res = response(ascii('abcd'), 'text/plain');

    expect(await readBodyCapped(res, 4)).toEqual({
      text: 'abcd',
      bytes: 4,
      truncated: false,
    });
  });

  it('drops a character cut in half by the cap', async () => {
    const res = response(ascii('aé'), 'text/plain; charset=utf-8');

    expect(await readBodyCapped(res, 2)).toEqual({
      text: 'a',
      bytes: 2,
      truncated: true,
    });
  });

  it('rejects and cancels the body when the signal aborts', async () => {
    const cancel = vi.fn();
    const silent = new ReadableStream<Uint8Array>({
      pull: () => undefined,
      cancel,
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('stop')), 50);

    await expect(
      readBodyCapped(new Response(silent), 1024, controller.signal),
    ).rejects.toThrow('stop');
    expect(cancel).toHaveBeenCalled();
  });
});
