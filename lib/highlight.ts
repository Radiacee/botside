import {
  createCssVariablesTheme,
  createHighlighterCore,
  type HighlighterCore,
} from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { SnippetLang } from './report/view-types';

const THEME = 'botside';

// One highlighter for the process, made on first use. It is forgotten only when making it
// fails, so a later call tries again; a snippet that fails to highlight keeps it.
let shared: Promise<HighlighterCore> | null = null;

function highlighter(): Promise<HighlighterCore> {
  shared ??= createHighlighterCore({
    themes: [
      createCssVariablesTheme({
        name: THEME,
        variablePrefix: '--shiki-',
        fontStyle: true,
      }),
    ],
    langs: [
      import('shiki/langs/liquid.mjs'),
      import('shiki/langs/php.mjs'),
      import('shiki/langs/json.mjs'),
      import('shiki/langs/html.mjs'),
      import('shiki/langs/tsx.mjs'),
    ],
    engine: createJavaScriptRegexEngine(),
  }).catch((error: unknown) => {
    shared = null;
    throw error;
  });
  return shared;
}

/**
 * Botside-generated code as HTML: one `<pre class="shiki botside">`. The only maker of HTML
 * strings (U2). Reads the clock (V8): call it inside 'use cache' or after connection() (U5).
 * Never throws.
 */
export async function highlight(
  code: string,
  lang: SnippetLang,
): Promise<string> {
  try {
    const shiki = await highlighter();
    // `txt` and `md` are not loaded grammars: Shiki's built-in `text` shows them plain (V9).
    return shiki.codeToHtml(code, {
      lang: lang === 'txt' || lang === 'md' ? 'text' : lang,
      theme: THEME,
    });
  } catch {
    return escapedHtml(code);
  }
}

/** The fallback `highlight` returns when Shiki fails: the code escaped, in the same `<pre>`. */
export function escapedHtml(code: string): string {
  return `<pre class="shiki botside" tabindex="0"><code>${escapeHtml(code)}</code></pre>`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
