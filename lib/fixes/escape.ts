import { LIMITS } from '@/lib/config';
import type { FixContext } from '@/lib/types';

// The only door through which a scanned string reaches a fix (rule S2). Each
// function returns text that is inert where its name says it goes.

export const PLACEHOLDER_ORIGIN = 'https://your-site.example';

// What placeholder() writes: a value the reader replaces by hand (rule S5).
export const PLACEHOLDER = /^REPLACE_WITH_[A-Z0-9_]+$/;

// A host that is inert anywhere a fix writes it, with no port.
const PLAIN_HOST = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;

// Characters a URL keeps that Liquid, Markdown or a template literal would read.
const URL_SPECIAL = /[{}`|\\^]/g;

// Characters that end a script element or start HTML, and the two line
// separators; JSON syntax never holds them outside a string.
const JSON_SPECIAL = /[<>&\u2028\u2029]/g;
const JSON_STRING = /"(?:[^"\\]|\\.)*"/g;
const BRACE = /[{}]/g;

const HTML_SPECIAL = /[&<>"'{}]/g;
const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '{': '&#123;',
  '}': '&#125;',
};

// White space and control characters, and the characters Markdown reads.
const MD_SPACE = /[\s\p{Cc}]+/gu;
const MD_SPECIAL = /[&<>{}\\`*_[\]()#|~!$]/g;

export function safeOrigin(ctx: Pick<FixContext, 'origin'>): string {
  const url = URL.parse(ctx.origin);
  const plain =
    url !== null &&
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.origin === ctx.origin &&
    url.port === '' &&
    PLAIN_HOST.test(url.host);
  return plain ? ctx.origin : PLACEHOLDER_ORIGIN;
}

// An absolute web URL on a plain host (a port fails the host test), with the
// characters of URL_SPECIAL percent-encoded; null for anything else.
export function safeUrl(url: string | null): string | null {
  if (url === null || url.length > LIMITS.maxUrlLength) return null;
  const parsed = URL.parse(url);
  if (
    parsed === null ||
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    !PLAIN_HOST.test(parsed.host)
  ) {
    return null;
  }
  return parsed.href.replace(URL_SPECIAL, percentEncode);
}

// JSON (two-space by default; an indent of 0 gives one line) that is also a TypeScript
// expression, with every character that could end a script element or open a Liquid tag
// written as an escape.
export function safeJson(value: unknown, indent = 2): string {
  return JSON.stringify(value ?? null, null, indent)
    .replace(JSON_SPECIAL, unicodeEscape)
    .replace(JSON_STRING, (token) => token.replace(BRACE, unicodeEscape));
}

export function jsonLdScript(value: unknown): string {
  return `<script type="application/ld+json">\n${safeJson(value)}\n</script>`;
}

export function htmlAttr(text: string): string {
  return escapeHtml(text);
}

export function htmlText(text: string): string {
  return escapeHtml(text);
}

// One line of Markdown that renders as the text itself. The `://`, `www.` and `@` that a
// GFM renderer would turn into a link are escaped too, so no text becomes one, and so is a
// start that would open a block where the text starts one: a list item (`-`, `+`, `N.`)
// or a rule (`---`). Every leading `-` and `+` is escaped, list or not.
export function mdText(text: string): string {
  return text
    .replace(MD_SPACE, ' ')
    .trim()
    .replace(MD_SPECIAL, (char) => HTML_ENTITIES[char] ?? `\\${char}`)
    .replace(/:\/\//g, '\\://')
    .replace(/www\./gi, (www) => `${www.slice(0, 3)}\\.`)
    .replace(/@/g, '\\@')
    .replace(/^[-+]/, '\\$&')
    .replace(/^(\d+)\.(?= |$)/, '$1\\.');
}

export function fence(code: string, lang: string): string {
  const runs = code.match(/`+/g) ?? [];
  const ticks = '`'.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  const body = code.endsWith('\n') ? code : `${code}\n`;
  return `${ticks}${lang}\n${body}${ticks}`;
}

export function placeholder(name: string): string {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  return `REPLACE_WITH_${words.join('_')}`;
}

function escapeHtml(text: string): string {
  return text.replace(HTML_SPECIAL, (char) => HTML_ENTITIES[char]);
}

function percentEncode(char: string): string {
  return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
}

function unicodeEscape(char: string): string {
  return `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
}
