/*
 * Scanners for raw HTML from arbitrary sites, up to 2 MB. They build no DOM and run
 * nothing. Each one moves past what it has read, so an unclosed tag, comment or quote
 * costs at most one more pass over the rest of the page, never one per occurrence.
 */

// An attribute's value: double-quoted, single-quoted or bare.
const VALUE = /\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/.source;

function attributePattern(name: string, flags: string): RegExp {
  return new RegExp(`\\s${name}${VALUE}`, flags);
}

const CLASS_ATTRIBUTE = attributePattern('class', 'gi');
const ID_ATTRIBUTE = attributePattern('id', 'gi');
const NAME_ATTRIBUTE = attributePattern('name', 'i');
const CONTENT_ATTRIBUTE = attributePattern('content', 'i');

// Enough of a title to compare it; the rest is not read.
const MAX_TITLE_LENGTH = 200;

function valueOf(match: RegExpMatchArray): string {
  return match[1] ?? match[2] ?? match[3] ?? '';
}

// The value of the first attribute in one tag that `pattern` finds, or null.
function attributeIn(tag: string, pattern: RegExp): string | null {
  const match = tag.match(pattern);
  return match ? valueOf(match) : null;
}

/** The value of every `class` or `id` attribute on the page, in document order. */
export function* attributeValues(
  html: string,
  name: 'class' | 'id',
): Generator<string> {
  const pattern = name === 'class' ? CLASS_ATTRIBUTE : ID_ATTRIBUTE;
  for (const match of html.matchAll(pattern)) yield valueOf(match);
}

/** The text of every HTML comment, in document order. A comment left open runs to the end. */
export function* htmlComments(html: string): Generator<string> {
  let open = html.indexOf('<!--');
  while (open >= 0) {
    const close = html.indexOf('-->', open + 4);
    yield html.slice(open + 4, close < 0 ? html.length : close);
    if (close < 0) return;
    open = html.indexOf('<!--', close + 3);
  }
}

/** The `content` of every `<meta>` tag whose `name` is `name` (lower case), in document order. */
export function metaContents(html: string, name: string): string[] {
  const contents: string[] = [];
  for (const { tag } of startTags(html, 'meta')) {
    const metaName = attributeIn(tag, NAME_ATTRIBUTE);
    const content = attributeIn(tag, CONTENT_ATTRIBUTE);
    if (metaName?.trim().toLowerCase() === name && content !== null) {
      contents.push(content);
    }
  }
  return contents;
}

/** The text of the first `<title>` element, whitespace collapsed, or null when there is none. */
export function titleText(html: string): string | null {
  const first = startTags(html, 'title').next();
  if (first.done) return null;
  const { end } = first.value;
  const close = html.indexOf('<', end);
  const stop = Math.min(
    close < 0 ? html.length : close,
    end + MAX_TITLE_LENGTH,
  );
  return html.slice(end, stop).replace(/\s+/g, ' ').trim();
}

// Each `<name …>` start tag, and the index just past its `>`. A tag that never closes ends
// the scan: no later tag can close either.
function* startTags(
  html: string,
  name: string,
): Generator<{ tag: string; end: number }> {
  const opening = new RegExp(`<${name}\\b`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = opening.exec(html)) !== null) {
    const close = html.indexOf('>', match.index);
    if (close < 0) return;
    yield { tag: html.slice(match.index, close + 1), end: close + 1 };
    opening.lastIndex = close + 1;
  }
}
