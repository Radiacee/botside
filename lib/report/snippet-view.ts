import { highlight } from '../highlight';
import type { Platform } from '../ids';
import type { Snippet } from '../types';
import { parseInstructions } from './instructions';
import type { HighlightedCode, SnippetLang, SnippetView } from './view-types';

/** Code as HTML: lib/highlight.ts, or a stand-in for it in tests. */
export type Highlighter = (code: string, lang: SnippetLang) => Promise<string>;

/**
 * The one place a Snippet becomes a SnippetView. A code snippet keeps its file name (null
 * when it has none) and caveats; an instructions snippet is read by `parseInstructions` and
 * each of its fenced blocks is highlighted. Never rejects: a highlighter that rejects or
 * throws gives the escaped fallback of lib/highlight.ts.
 */
export async function snippetView(
  snippet: Snippet,
  platform: Platform,
  highlightFn: Highlighter = highlight,
): Promise<SnippetView> {
  const caveats = [...snippet.caveats];
  if (snippet.kind === 'code') {
    return {
      kind: 'code',
      platform,
      filename: snippet.filename ?? null,
      code: await highlighted(snippet.code, snippet.lang, highlightFn),
      caveats,
    };
  }
  const { steps, blocks } = parseInstructions(snippet.code);
  return {
    kind: 'instructions',
    platform,
    steps,
    blocks: await Promise.all(
      blocks.map((block) => highlighted(block.code, block.lang, highlightFn)),
    ),
    caveats,
  };
}

async function highlighted(
  code: string,
  lang: SnippetLang,
  highlightFn: Highlighter,
): Promise<HighlightedCode> {
  let html: string;
  try {
    html = await highlightFn(code, lang);
  } catch {
    html = escapedFallback(code);
  }
  return { lang, code, html };
}

// The fallback lib/highlight.ts returns when Shiki fails, byte for byte (its test pins the
// two together). lib/highlight.ts does not export it, and leaf tasks may not edit that file.
function escapedFallback(code: string): string {
  const escaped = code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
  return `<pre class="shiki botside" tabindex="0"><code>${escaped}</code></pre>`;
}
