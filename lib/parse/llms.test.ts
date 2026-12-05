import { describe, expect, it } from 'vitest';
import type { FetchOk, FetchResult, TextFileFacts } from '@/lib/types';
import { failFetch, okFetch } from '@/test/helpers/snapshot';
import { markdownFromFetch, textFileFromFetch } from './llms';

const LLMS_URL = 'https://shop.example/llms.txt';
const PAGE_URL = 'https://shop.example/';
const HTML =
  '<!doctype html>\n<html lang="en"><head><title>Shop</title></head><body><p>Hello</p></body></html>';

/** A 200 `text/plain` response, unless `init` says otherwise. */
function textFetch(body: string, init?: Partial<FetchOk>): FetchOk {
  return okFetch(LLMS_URL, body, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    ...init,
  });
}

function read(body: string): TextFileFacts {
  return textFileFromFetch(textFetch(body));
}

const NO_FILE = { hasTitle: false, linkCount: 0, bytes: 0 };

describe('textFileFromFetch', () => {
  it('reads the title and links of a file', () => {
    const body = '# Title\n\n> summary\n\n- [Docs](https://x.example/docs)';
    expect(read(body)).toEqual({
      state: 'present',
      hasTitle: true,
      linkCount: 1,
      bytes: Buffer.byteLength(body),
    });
  });

  it('reports the bytes the fetch read', () => {
    expect(
      textFileFromFetch(
        textFetch('# Shop\n- [Docs](/docs)', {
          bytes: 512 * 1024,
          truncated: true,
        }),
      ),
    ).toEqual({
      state: 'present',
      hasTitle: true,
      linkCount: 1,
      bytes: 512 * 1024,
    });
  });

  it('reads a file served as text/html', () => {
    const body = '# Shop\n- [Docs](/docs)';
    expect(textFileFromFetch(okFetch(LLMS_URL, body))).toEqual({
      state: 'present',
      hasTitle: true,
      linkCount: 1,
      bytes: Buffer.byteLength(body),
    });
  });

  it.each<[string, FetchResult]>([
    ['an HTML page', okFetch(LLMS_URL, HTML)],
    ['an HTML page served as text', textFetch(HTML)],
    ['an empty body', textFetch('')],
    ['a blank body', textFetch(' \n\t\r\n')],
  ])('reads %s as absent', (_, result) => {
    expect(textFileFromFetch(result)).toEqual({ state: 'absent', ...NO_FILE });
  });

  it.each([404, 410])('reads a %i as absent', (status) => {
    expect(textFileFromFetch(textFetch('Not found', { status }))).toEqual({
      state: 'absent',
      ...NO_FILE,
    });
  });

  it.each<[string, FetchResult | null]>([
    ['no fetch', null],
    ['a failed fetch', failFetch('timeout')],
    ['a server error', textFetch('Unavailable', { status: 503 })],
    ['a forbidden file', textFetch('# Shop', { status: 403 })],
  ])('cannot tell from %s', (_, result) => {
    expect(textFileFromFetch(result)).toEqual({ state: 'unknown', ...NO_FILE });
  });

  it.each([
    ['# Shop', true],
    ['\n\n  \n# Shop\nMore', true],
    ['\r\n# Shop\r\n', true],
    ['﻿# Shop', true],
    ['  # Shop', true],
    ['## Shop', false],
    ['#Shop', false],
    ['# ', false],
    ['#\n# Shop', false],
    ['Shop\n# Title', false],
    ['- [Docs](/docs)\n# Shop', false],
  ])('finds a title in %j: %s', (body, hasTitle) => {
    expect(read(body).hasTitle).toBe(hasTitle);
  });

  it.each([
    ['- [Docs](https://x.example/docs): the docs', 1],
    ['[A](/a) and [B](https://x.example/b "B") and [C](/c#part)', 3],
    ['- [Docs](/docs)\n- [API](/api)\n- [Blog](/blog)', 3],
    ['![Logo](/logo.png)', 0],
    ['[Docs][1]\n\n[1]: https://x.example/docs', 0],
    ['<https://x.example/docs> and https://x.example/api', 0],
    ['[Docs]\n(/docs)', 0],
    ['[Docs]()', 0],
  ])('counts the links in %j: %i', (body, linkCount) => {
    expect(read(body).linkCount).toBe(linkCount);
  });

  // Unclosed link syntax must not make the search quadratic.
  it('counts links in a long file without links quickly', () => {
    expect(read(`# Shop\n${'['.repeat(500_000)}`).linkCount).toBe(0);
    expect(read(`# Shop\n${'[a]('.repeat(100_000)}`).linkCount).toBe(0);
  });
});

describe('markdownFromFetch', () => {
  /** The page fetched again with `Accept: text/markdown`. */
  function probe(contentType: string | null, init?: Partial<FetchOk>): FetchOk {
    return okFetch(PAGE_URL, '# Shop', {
      headers: contentType === null ? {} : { 'content-type': contentType },
      ...init,
    });
  }

  it.each(['text/markdown', 'text/markdown; charset=utf-8', 'Text/Markdown'])(
    'reads %s as supported',
    (contentType) => {
      expect(markdownFromFetch(probe(contentType))).toEqual({
        state: 'supported',
        contentType,
      });
    },
  );

  it('reads an HTML answer as unsupported', () => {
    expect(markdownFromFetch(okFetch(PAGE_URL, HTML))).toEqual({
      state: 'unsupported',
      contentType: 'text/html; charset=utf-8',
    });
  });

  it('reads a plain-text answer as unsupported', () => {
    expect(markdownFromFetch(probe('text/plain'))).toEqual({
      state: 'unsupported',
      contentType: 'text/plain',
    });
  });

  it('reads an answer without a content type as unsupported', () => {
    expect(markdownFromFetch(probe(null))).toEqual({
      state: 'unsupported',
      contentType: null,
    });
  });

  it.each<[string, FetchResult | null]>([
    ['no fetch', null],
    ['a failed fetch', failFetch('timeout')],
    ['a 404', probe('text/markdown', { status: 404 })],
    ['a 406', probe('text/html', { status: 406 })],
    ['a server error', probe('text/markdown', { status: 500 })],
  ])('cannot tell from %s', (_, result) => {
    expect(markdownFromFetch(result)).toEqual({
      state: 'unknown',
      contentType: null,
    });
  });
});
