import { load, type CheerioAPI } from 'cheerio';
import type { FetchResult, SitemapFacts } from '../types';
import { auxFileResponse } from './aux-file';

// The entry element of each sitemap root (sitemaps.org protocol). A Map, because the body
// names the root, and a plain object would also find `toString`.
const ENTRY_TAGS = new Map([
  ['urlset', 'url'],
  ['sitemapindex', 'sitemap'],
]);

// domhandler's `Element`, which cheerio does not re-export.
type XmlElement = ReturnType<
  ReturnType<CheerioAPI['root']>['children']
>[number];

/**
 * What a sitemap fetch says (see `auxFileResponse`): null when it cannot tell. A 404 or 410,
 * and a body that is not one well-formed `<urlset>` or `<sitemapindex>`, are `invalid`.
 * Entries count when they have a `<loc>`. A truncated body is read as far as it goes: its
 * root need not close, only the entries closed before the cut count, and there must be one.
 */
export function sitemapFromFetch(
  result: FetchResult | null,
): SitemapFacts | null {
  const response = auxFileResponse(result);
  if (response === 'unknown') return null;
  if (response === 'absent') return invalidSitemap();
  return parseSitemap(response.body, response.truncated);
}

function parseSitemap(xml: string, truncated: boolean): SitemapFacts {
  // End offsets show which elements the source closed (see `closedInSource`).
  const $ = load(xml, { xml: { withEndIndices: true } });
  const roots = $.root().children();
  // One root element, and no text around it (a PHP warning, say).
  if (roots.length !== 1 || /\S/.test($.root().contents().not('*').text())) {
    return invalidSitemap();
  }
  const root = roots[0];
  const entryTag = ENTRY_TAGS.get(root.name);
  if (entryTag === undefined) return invalidSitemap();
  if (!truncated && !closedThroughout($, xml, root)) return invalidSitemap();
  const entries = roots
    .children(entryTag)
    .toArray()
    // Only entries closed before a cut count; in a complete body, all are closed.
    .filter(
      (entry) =>
        closedThroughout($, xml, entry) && childText($, entry, 'loc') !== '',
    );
  if (truncated && entries.length === 0) return invalidSitemap();
  const hasLastmod = entries.some(
    (entry) => childText($, entry, 'lastmod') !== '',
  );
  return root.name === 'urlset'
    ? { kind: 'urlset', urlCount: entries.length, childCount: 0, hasLastmod }
    : { kind: 'index', urlCount: 0, childCount: entries.length, hasLastmod };
}

function invalidSitemap(): SitemapFacts {
  return { kind: 'invalid', urlCount: 0, childCount: 0, hasLastmod: false };
}

/** Whether the source closes `el` and every element inside it. */
function closedThroughout($: CheerioAPI, xml: string, el: XmlElement): boolean {
  // A loop rather than recursion: a hostile body can nest deeper than the call stack.
  const pending = [el];
  for (let next = pending.pop(); next; next = pending.pop()) {
    if (!closedInSource(xml, next)) return false;
    for (const child of $(next).children().toArray()) pending.push(child);
  }
  return true;
}

/**
 * Whether the source closes `el` itself, with its own end tag or as an empty-element tag.
 * The parser never rejects input: it closes an element left open at a later end tag or at
 * the end of the text, and then the element's source does not end with its own end tag.
 */
function closedInSource(xml: string, el: XmlElement): boolean {
  const last = el.endIndex ?? xml.length; // the element's last character
  if (last >= xml.length) return false; // closed by the end of the text
  if (el.children.length === 0 && xml.startsWith('/>', last - 1)) return true;
  // Otherwise the source must end with the element's own end tag: `</name>`, `</name >`.
  const tag = xml.lastIndexOf('<', last);
  return (
    xml.startsWith(`</${el.name}`, tag) &&
    /^\s*>$/.test(xml.slice(tag + el.name.length + 2, last + 1))
  );
}

/** The text of `el`'s first `name` child, such as `<loc>`; '' if it holds elements. */
function childText($: CheerioAPI, el: XmlElement, name: string): string {
  const child = $(el).children(name).first();
  // `text()` recurses into nested elements, which can exhaust the stack.
  return child.children().length === 0 ? child.text().trim() : '';
}
