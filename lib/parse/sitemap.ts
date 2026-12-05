import type { FetchResult, SitemapFacts } from '../types';
import { auxFileResponse } from './aux-file';

/** Where a root's entries sit, and which of their children give a URL and a date. */
interface Shape {
  kind: 'urlset' | 'index';
  parents: string[]; // the elements between the root and an entry
  entry: string;
  loc: string | null; // the child whose text an entry needs; null: every entry counts
  date: string;
}

/** An entry being read. `depth` counts the open elements while it is the innermost. */
interface Entry {
  depth: number;
  located: boolean;
  dated: boolean;
}

/** A child of the entry whose own text, if any, locates or dates the entry. */
interface Field {
  depth: number;
  role: 'located' | 'dated';
  text: boolean;
}

// Search engines accept RSS 2.0 and Atom feeds as sitemaps, so they read as URL sets. A
// Map, because the body names the root, and a plain object would also find `toString`.
const SHAPES = new Map<string, Shape>([
  [
    'urlset',
    { kind: 'urlset', parents: [], entry: 'url', loc: 'loc', date: 'lastmod' },
  ],
  [
    'sitemapindex',
    {
      kind: 'index',
      parents: [],
      entry: 'sitemap',
      loc: 'loc',
      date: 'lastmod',
    },
  ],
  [
    'rss',
    {
      kind: 'urlset',
      parents: ['channel'],
      entry: 'item',
      loc: null,
      date: 'pubDate',
    },
  ],
  [
    'feed',
    { kind: 'urlset', parents: [], entry: 'entry', loc: null, date: 'updated' },
  ],
]);

// A line of a text sitemap: one absolute http(s) URL.
const URL_LINE = /^https?:\/\/[^\s/]\S*$/i;
// Tags, matched where the scan stands (`y`). A name, each attribute and its quoted value
// can only match one way, so a failed match gives up in time linear in the tag's length.
const START_TAG =
  /<([^\s/<>="']+)(?:\s+[^\s/<>="']+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>/y;
const END_TAG = /<\/([^\s/<>="']+)\s*>/y;

/**
 * What a sitemap fetch says (see `auxFileResponse`): null when it cannot tell, and
 * `invalid` for a 404 or 410 and for a body that is no sitemap. The body is read in one pass,
 * without building a tree, so hostile nesting costs no more than its length. An XML sitemap
 * is one well-formed `<urlset>` or `<sitemapindex>` whose entries count when they have a
 * `<loc>`; an RSS 2.0 or Atom feed is a URL set of its items, and a text sitemap one of its
 * lines.
 */
export function sitemapFromFetch(
  result: FetchResult | null,
): SitemapFacts | null {
  const response = auxFileResponse(result);
  if (response === 'unknown') return null;
  if (response === 'absent') return invalidSitemap();
  const { body, truncated } = response;
  // XML starts with markup; any other body can only be a text sitemap.
  if (/^\s*</.test(body)) return readXmlSitemap(body, truncated);
  return readTextSitemap(body, truncated) ?? invalidSitemap();
}

function invalidSitemap(): SitemapFacts {
  return { kind: 'invalid', urlCount: 0, childCount: 0, hasLastmod: false };
}

/**
 * A text sitemap, one absolute http(s) URL on every non-empty line, so never an HTML page;
 * null when `text` is not one. A truncated body loses its last line, which the cut may have
 * stopped mid-URL.
 */
function readTextSitemap(
  text: string,
  truncated: boolean,
): SitemapFacts | null {
  const lines = text.split(/\r\n|\r|\n/);
  if (truncated) lines.pop();
  const urls = lines.map((line) => line.trim()).filter((line) => line !== '');
  if (urls.length === 0 || !urls.every((line) => URL_LINE.test(line))) {
    return null;
  }
  return {
    kind: 'urlset',
    urlCount: urls.length,
    childCount: 0,
    hasLastmod: false,
  };
}

/**
 * An XML sitemap or feed, read from its tokens. A complete body must be one well-formed root
 * of a known shape. A truncated body must be well-formed up to the cut, where elements may
 * stay open, and only the entries closed before the cut count; there must be one.
 */
function readXmlSitemap(xml: string, truncated: boolean): SitemapFacts {
  const open: string[] = []; // the names of the open elements, root first
  let shape: Shape | undefined;
  let entry: Entry | null = null;
  let field: Field | null = null;
  let counted = 0;
  let hasLastmod = false;
  for (const token of xmlTokens(xml)) {
    if (token.kind === 'error') return invalidSitemap();
    if (token.kind === 'cut') {
      if (truncated) break;
      return invalidSitemap();
    }
    if (token.kind === 'text') {
      if (!/\S/.test(token.text)) continue;
      // No text may stand outside the root (a PHP warning, say).
      if (open.length === 0) return invalidSitemap();
      if (field?.depth === open.length) field.text = true;
      continue;
    }
    if (token.kind === 'open') {
      if (open.length === 0 && shape) return invalidSitemap(); // a second root
      shape ??= SHAPES.get(token.name);
      if (!shape) return invalidSitemap(); // neither a sitemap nor a feed
      if (entry && !field && open.length === entry.depth) {
        field = fieldOf(shape, token.name, open.length + 1);
      } else if (isEntry(shape, open, token.name)) {
        const located = shape.loc === null;
        entry = { depth: open.length + 1, located, dated: false };
      }
      open.push(token.name);
      if (!token.empty) continue;
    }
    // An end tag, or the end of an empty-element tag.
    if (open.at(-1) !== token.name) return invalidSitemap(); // stray or mismatched
    open.pop();
    if (entry) {
      if (field && open.length < field.depth) {
        if (field.text) entry[field.role] = true;
        field = null;
      }
      if (open.length < entry.depth) {
        if (entry.located) {
          counted++;
          hasLastmod ||= entry.dated;
        }
        entry = null;
      }
    }
  }
  if (!shape || (truncated ? counted === 0 : open.length > 0)) {
    return invalidSitemap();
  }
  return shape.kind === 'index'
    ? { kind: 'index', urlCount: 0, childCount: counted, hasLastmod }
    : { kind: 'urlset', urlCount: counted, childCount: 0, hasLastmod };
}

/** Whether an element named `name`, opening inside `open`, is an entry of `shape`. */
function isEntry(shape: Shape, open: string[], name: string): boolean {
  return (
    name === shape.entry &&
    open.length === shape.parents.length + 1 &&
    shape.parents.every((parent, i) => open[i + 1] === parent)
  );
}

/** The field for an entry's child named `name`, at `depth`; null if it is neither. */
function fieldOf(shape: Shape, name: string, depth: number): Field | null {
  if (name === shape.loc) return { depth, role: 'located', text: false };
  if (name === shape.date) return { depth, role: 'dated', text: false };
  return null;
}

type XmlToken =
  | { kind: 'open'; name: string; empty: boolean } // `empty`: `<name/>`
  | { kind: 'close'; name: string }
  | { kind: 'text'; text: string } // character data, including CDATA sections
  | { kind: 'cut' } // markup that the end of the text cuts off
  | { kind: 'error' }; // a tag that is not well-formed

/**
 * The tags and text of an XML document, in order, without building a tree. Comments,
 * processing instructions and declarations such as `<!DOCTYPE>` are skipped. Stops after a
 * cut or an error. Each step starts where the last one ended, so the scan is linear.
 */
function* xmlTokens(xml: string): Generator<XmlToken> {
  let at = 0;
  while (at < xml.length) {
    const markup = xml.indexOf('<', at);
    if (markup !== at) {
      yield {
        kind: 'text',
        text: xml.slice(at, markup < 0 ? undefined : markup),
      };
      if (markup < 0) return;
      at = markup;
    }
    let end: number; // just past the markup, or -1 when the text ends first
    if (xml.startsWith('<!--', at)) {
      end = endOf(xml, '-->', at + 4);
    } else if (xml.startsWith('<![CDATA[', at)) {
      end = endOf(xml, ']]>', at + 9);
      if (end >= 0) yield { kind: 'text', text: xml.slice(at + 9, end - 3) };
    } else if (xml.startsWith('<?', at)) {
      end = endOf(xml, '?>', at + 2);
    } else if (xml.startsWith('<!', at)) {
      end = endOf(xml, '>', at + 2);
    } else {
      const pattern = xml.startsWith('</', at) ? END_TAG : START_TAG;
      pattern.lastIndex = at;
      const tag = pattern.exec(xml);
      if (tag === null) {
        // A tag that never ends was cut off; one that ends without matching is malformed.
        yield xml.includes('>', at) ? { kind: 'error' } : { kind: 'cut' };
        return;
      }
      end = pattern.lastIndex;
      yield pattern === END_TAG
        ? { kind: 'close', name: tag[1] }
        : { kind: 'open', name: tag[1], empty: tag[2] === '/' };
    }
    if (end < 0) {
      yield { kind: 'cut' };
      return;
    }
    at = end;
  }
}

/** The index just past the first `terminator` at or after `from`, or -1. */
function endOf(xml: string, terminator: string, from: number): number {
  const at = xml.indexOf(terminator, from);
  return at < 0 ? -1 : at + terminator.length;
}
