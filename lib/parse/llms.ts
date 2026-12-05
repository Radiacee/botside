import type { FetchResult, MarkdownProbe, TextFileFacts } from '../types';
import { auxFileResponse } from './aux-file';
import { looksLikeHtml } from './sniff';

// An inline Markdown link, `[text](destination "title")`; the first group is `!` for an
// image. Link text without brackets or line breaks, and a destination without parentheses
// or spaces, keep the search linear on any input.
const INLINE_LINK = /(!?)\[[^[\]\r\n]*\]\([^()\s]+(?:[ \t][^()\r\n]*)?\)/g;
const MARKDOWN_TYPE = /^text\/markdown/i;

/**
 * What an llms.txt or agents.md fetch says about the file (see `auxFileResponse`). An empty
 * body, or a catch-all route's HTML page, is no file. Judged by the body alone, as for
 * robots.txt: clients read the text whatever its content type.
 */
export function textFileFromFetch(result: FetchResult | null): TextFileFacts {
  const response = auxFileResponse(result);
  if (typeof response === 'string') return noTextFile(response);
  const { body, bytes } = response;
  if (body.trim() === '' || looksLikeHtml(body)) return noTextFile('absent');
  return {
    state: 'present',
    hasTitle: hasTitle(body),
    linkCount: countLinks(body),
    bytes,
  };
}

/**
 * Whether the page, fetched again with `Accept: text/markdown`, came back as Markdown (see
 * `auxFileResponse`).
 */
export function markdownFromFetch(result: FetchResult | null): MarkdownProbe {
  const response = auxFileResponse(result);
  if (typeof response === 'string') {
    return { state: 'unknown', contentType: null };
  }
  const contentType = response.headers['content-type'] ?? null;
  return {
    state: MARKDOWN_TYPE.test(contentType ?? '') ? 'supported' : 'unsupported',
    contentType,
  };
}

function noTextFile(state: 'absent' | 'unknown'): TextFileFacts {
  return { state, hasTitle: false, linkCount: 0, bytes: 0 };
}

/** Whether the first non-empty line is a level-one heading with text: `# Title`. */
function hasTitle(text: string): boolean {
  // From the first character that is not white space to the end of its line.
  const firstLine = /\S.*/.exec(text)?.[0] ?? '';
  return firstLine.startsWith('# ') && firstLine.slice(2).trim() !== '';
}

/** The number of inline Markdown links, `[text](url)`, leaving out images. */
function countLinks(text: string): number {
  let count = 0;
  for (const [, image] of text.matchAll(INLINE_LINK)) {
    if (!image) count++;
  }
  return count;
}
