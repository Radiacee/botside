import { THRESHOLDS } from '../config';
import type { PageFacts } from '../types';
import {
  type DomElement,
  type DomNode,
  SKIPPED_ELEMENTS,
  isElement,
  ownText,
  parseHtml,
  walk,
} from './dom';
import { countWords } from './words';

const MAX_LINKS = 500;
const MAX_SCRIPTS = 200;
// An h1 or link text is cut at this length, and read from at most this many text parts:
// elements nested inside each other would otherwise each repeat the text below them.
const MAX_ELEMENT_TEXT = 500;
const MAX_ELEMENT_PARTS = 2_000;

/** Ids of the elements that single-page-app frameworks render into, in report order. */
const APP_ROOT_IDS = ['root', 'app', '__next', '__nuxt', 'svelte'];

/** The crawlers whose robots rules count: every crawler, Googlebot and Bingbot. */
const ROBOTS_AGENTS = new Set(['robots', 'googlebot', 'bingbot']);
/** Robots rules that take a value after a colon; another name before a colon is a crawler. */
const VALUED_ROBOTS_RULES = new Set([
  'max-snippet',
  'max-image-preview',
  'max-video-preview',
  'unavailable_after',
]);
// `name: rest`, where the name is a crawler (`googlebot: noindex`) or a valued rule.
const NAME_AND_VALUE = /^([a-z0-9_.-]+)\s*:\s*(.*)$/;

// Elements whose text is never page text: code, styles, the document title, and the
// fallback content of embedded documents.
const NON_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'title',
  'iframe',
  'noembed',
  'noframes',
]);
// What a document head may hold. Any other element, or text, starts the body, as in the
// HTML parsing algorithm; Google stops reading the head there too. A <noscript> in the
// head is opaque, as it is to a browser that runs scripts.
const HEAD_ELEMENTS = new Set([
  'html',
  'head',
  'base',
  'basefont',
  'bgsound',
  'link',
  'meta',
  'noframes',
  'noscript',
  'script',
  'style',
  'template',
  'title',
]);
// Phrasing elements that do not end a word: `Hel<b>lo</b>` reads "Hello". Every other
// element separates the words on either side of it.
const INLINE_ELEMENTS = new Set([
  'a',
  'abbr',
  'acronym',
  'b',
  'bdi',
  'bdo',
  'big',
  'cite',
  'code',
  'data',
  'del',
  'dfn',
  'em',
  'font',
  'i',
  'ins',
  'kbd',
  'label',
  'mark',
  'nobr',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'time',
  'tt',
  'u',
  'var',
  'wbr',
]);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
// Inputs that are not fields a person fills in.
const NON_FIELD_INPUTS = new Set([
  'hidden',
  'submit',
  'button',
  'image',
  'reset',
]);
// HTML's whitespace; any other character in head text starts the body.
const NOT_HTML_WHITESPACE = /[^\t\n\f\r ]/;

/**
 * The facts a crawler that runs no JavaScript can read in `html`, fetched from `baseUrl`.
 * Relative URLs resolve against the page's <base href>, else `baseUrl`. Never throws.
 */
export function parsePage(html: string, baseUrl: string): PageFacts {
  const reader = new PageReader();
  walk(parseHtml(html), reader.enter, reader.leave);
  return reader.facts(baseUrl);
}

/**
 * The robots rules in a robots meta tag's content or an X-Robots-Tag header value,
 * lower-cased and without duplicates. Rules scoped to another crawler (`otherbot: noindex`)
 * are dropped; Googlebot's and Bingbot's are kept. Rules may be separated by commas or
 * spaces, and `max-snippet: 0` reads as `max-snippet:0`.
 */
export function parseRobotsDirectives(value: string): string[] {
  // Header values may be missing at run time, whatever their type says.
  if (typeof value !== 'string') return [];
  const rules = new Set<string>();
  let applies = true;
  for (const segment of value.toLowerCase().split(',')) {
    let rule = segment.trim();
    const scope = NAME_AND_VALUE.exec(rule);
    if (scope && !VALUED_ROBOTS_RULES.has(scope[1])) {
      // A crawler's name scopes the rules that follow, up to the next name.
      applies = ROBOTS_AGENTS.has(scope[1]);
      rule = scope[2];
    }
    if (!applies || rule === '') continue;
    const valued = NAME_AND_VALUE.exec(rule);
    if (valued && VALUED_ROBOTS_RULES.has(valued[1])) {
      rules.add(`${valued[1]}:${valued[2]}`);
    } else {
      for (const token of rule.split(/\s+/)) rules.add(token);
    }
  }
  return [...rules];
}

/* reading the page */

// Where text sits: shown, inside <noscript>, or hidden from readers.
type TextKind = 'visible' | 'noscript' | 'hidden';

interface Metadata {
  title: string | null;
  description: string | null;
  og: Map<string, string>;
  canonical: string | null;
}

interface Context {
  kind: TextKind;
  nonText: boolean;
  inLabel: boolean;
  inNoscript: boolean;
}

interface RawLink {
  href: string;
  start: number;
  end: number;
}

interface Frame {
  context: Context;
  separatesWords: boolean;
  h1Start: number | null;
  link: RawLink | null;
}

const PAGE_CONTEXT: Context = {
  kind: 'visible',
  nonText: false,
  inLabel: false,
  inNoscript: false,
};

/** Collects page facts in one walk over the document. */
class PageReader {
  private readonly head = emptyMetadata();
  private readonly body = emptyMetadata();
  private inBody = false;
  private baseHref: string | null = null;
  private htmlAttrs: Record<string, string> | null = null;
  private bodyClasses: string[] | null = null;
  private readonly robots = new Set<string>();
  private readonly generators = new Set<string>();
  // The page's text in document order, each part tagged with where it sits.
  private readonly parts: string[] = [];
  private readonly kinds: TextKind[] = [];
  private readonly h1: { start: number; end: number }[] = [];
  private headingCount = 0;
  private readonly landmarks = { main: 0, nav: 0, header: 0, footer: 0 };
  private readonly images = { total: 0, withAlt: 0 };
  private readonly controls: { id: string | undefined; labelled: boolean }[] =
    [];
  private readonly labelTargets = new Set<string>();
  private readonly links: RawLink[] = [];
  private readonly scripts: string[] = [];
  private readonly appRoots = new Set<string>();
  private readonly frames: Frame[] = [];

  readonly enter = (node: DomNode): boolean => {
    const context = this.frames.at(-1)?.context ?? PAGE_CONTEXT;
    if (node.type === 'text') {
      this.text(node.data, context);
      return true;
    }
    return isElement(node) ? this.element(node, context) : true;
  };

  readonly leave = (): void => {
    const frame = this.frames.pop();
    if (!frame) return;
    if (frame.h1Start !== null) {
      this.h1.push({ start: frame.h1Start, end: this.parts.length });
    }
    if (frame.link) frame.link.end = this.parts.length;
    if (frame.separatesWords) this.addPart(' ', frame.context.kind);
  };

  private text(data: string, context: Context): void {
    if (context.nonText) return;
    if (!this.inBody && !context.inNoscript && NOT_HTML_WHITESPACE.test(data)) {
      this.inBody = true;
    }
    this.addPart(data, context.kind);
  }

  private element(element: DomElement, parent: Context): boolean {
    const { name, attribs } = element;
    if (!this.inBody && !parent.inNoscript && !HEAD_ELEMENTS.has(name)) {
      this.inBody = true;
    }
    const skipped = SKIPPED_ELEMENTS.has(name);
    const context: Context = {
      kind: textKind(parent.kind, element),
      nonText: parent.nonText || NON_TEXT_ELEMENTS.has(name),
      inLabel: parent.inLabel || name === 'label',
      inNoscript: parent.inNoscript || name === 'noscript',
    };
    const visible = !skipped && context.kind === 'visible' && !context.nonText;
    const frame: Frame = {
      context,
      separatesWords: !INLINE_ELEMENTS.has(name),
      h1Start: null,
      link: null,
    };
    if (frame.separatesWords) this.addPart(' ', context.kind);
    if (!skipped) {
      this.readMarkup(element, this.inBody ? this.body : this.head);
      if (name === 'a' && attribs.href !== undefined) {
        frame.link = { href: attribs.href, start: this.parts.length, end: 0 };
        this.links.push(frame.link);
      }
    }
    if (visible) {
      this.readContent(element, parent);
      if (name === 'h1') frame.h1Start = this.parts.length;
    }
    this.frames.push(frame);
    return !skipped;
  }

  // Facts a crawler reads from the markup, whether or not the element is shown.
  private readMarkup(element: DomElement, section: Metadata): void {
    const { attribs } = element;
    switch (element.name) {
      case 'html':
        this.htmlAttrs ??= copyAttributes(attribs);
        break;
      case 'body':
        this.bodyClasses ??= (attribs.class ?? '').split(/\s+/).filter(Boolean);
        break;
      case 'base':
        if (attribs.href !== undefined) this.baseHref ??= attribs.href;
        break;
      case 'title':
        section.title ??= nonBlank(ownText(element));
        break;
      case 'meta':
        this.readMeta(attribs, section);
        break;
      case 'link':
        if (hasToken(attribs.rel, 'canonical') && attribs.href?.trim()) {
          section.canonical ??= attribs.href;
        }
        break;
      case 'script':
        if (attribs.src !== undefined) this.scripts.push(attribs.src);
        break;
      case 'label':
        if (attribs.for !== undefined) this.labelTargets.add(attribs.for);
        break;
    }
    if (attribs.id !== undefined && APP_ROOT_IDS.includes(attribs.id)) {
      this.appRoots.add(attribs.id);
    }
  }

  private readMeta(attribs: DomElement['attribs'], section: Metadata): void {
    const content = nonBlank(attribs.content);
    if (content === null) return;
    const name = (attribs.name ?? '').trim().toLowerCase();
    if (name === 'description') {
      section.description ??= content;
    } else if (name === 'generator') {
      this.generators.add(content);
    } else if (ROBOTS_AGENTS.has(name)) {
      for (const rule of parseRobotsDirectives(content)) this.robots.add(rule);
    }
    const property = (attribs.property ?? '').trim().toLowerCase();
    if (property.startsWith('og:') && property.length > 3) {
      if (!section.og.has(property)) section.og.set(property, content);
    }
  }

  // Facts about what the page shows: only elements that are rendered count.
  private readContent(element: DomElement, parent: Context): void {
    const { name, attribs } = element;
    if (HEADINGS.has(name)) this.headingCount++;
    if (name === 'main' || hasToken(attribs.role, 'main')) {
      this.landmarks.main++;
    } else if (name === 'nav') {
      this.landmarks.nav++;
    } else if (name === 'header') {
      this.landmarks.header++;
    } else if (name === 'footer') {
      this.landmarks.footer++;
    }
    if (name === 'img') {
      this.images.total++;
      if (attribs.alt !== undefined) this.images.withAlt++;
    }
    const field =
      name === 'input'
        ? !NON_FIELD_INPUTS.has((attribs.type ?? 'text').trim().toLowerCase())
        : name === 'select' || name === 'textarea';
    if (field) {
      this.controls.push({
        id: attribs.id,
        labelled:
          parent.inLabel ||
          nonBlank(attribs['aria-label']) !== null ||
          nonBlank(attribs['aria-labelledby']) !== null,
      });
    }
  }

  private addPart(text: string, kind: TextKind): void {
    this.parts.push(text);
    this.kinds.push(kind);
  }

  facts(baseUrl: string): PageFacts {
    const base = documentBase(this.baseHref, baseUrl);
    const visibleText = this.joined('visible');
    const wordCount = countWords(visibleText);
    const root = APP_ROOT_IDS.find((id) => this.appRoots.has(id)) ?? null;
    const { head, body } = this;
    const og = new Map(head.og);
    for (const [key, value] of body.og) if (!og.has(key)) og.set(key, value);
    return {
      title: head.title ?? body.title,
      metaDescription: head.description ?? body.description,
      og: Object.fromEntries(og),
      metaInBody: [
        ...(head.title === null && body.title !== null ? ['title'] : []),
        ...(head.description === null && body.description !== null
          ? ['description']
          : []),
        ...[...body.og.keys()].filter((key) => !head.og.has(key)),
      ],
      canonical: resolveUrl(head.canonical ?? body.canonical, base),
      lang: nonBlank(this.htmlAttrs?.lang),
      robotsDirectives: [...this.robots],
      generator:
        this.generators.size > 0 ? [...this.generators].join(', ') : null,
      htmlAttrs: this.htmlAttrs ?? {},
      bodyClasses: this.bodyClasses ?? [],
      h1: this.h1.map(({ start, end }) =>
        this.rangeText(start, end, 'visible'),
      ),
      headingCount: this.headingCount,
      landmarks: { ...this.landmarks },
      images: { ...this.images },
      formControls: {
        total: this.controls.length,
        labelled: this.controls.filter(
          ({ id, labelled }) =>
            labelled || (id !== undefined && this.labelTargets.has(id)),
        ).length,
      },
      links: this.resolvedLinks(base),
      scripts: this.resolvedScripts(base),
      visibleText,
      wordCount,
      noscriptText: this.joined('noscript'),
      appShell: {
        detected: root !== null && wordCount < THRESHOLDS.shellMaxWords,
        root: root === null ? null : `#${root}`,
      },
    };
  }

  // All text of one kind, whitespace collapsed.
  private joined(kind: TextKind): string {
    const pieces: string[] = [];
    for (let i = 0; i < this.parts.length; i++) {
      if (this.kinds[i] === kind) pieces.push(this.parts[i]);
    }
    return collapse(pieces.join(''));
  }

  // The text of the parts from `start` to `end`, of one kind or (null) of any, cut short.
  private rangeText(start: number, end: number, kind: TextKind | null): string {
    let text = '';
    const last = Math.min(end, start + MAX_ELEMENT_PARTS);
    for (let i = start; i < last && text.length < 2 * MAX_ELEMENT_TEXT; i++) {
      if (kind !== null && this.kinds[i] !== kind) continue;
      text += this.parts[i].slice(0, 2 * MAX_ELEMENT_TEXT - text.length);
    }
    const collapsed = collapse(text);
    return collapsed.length > MAX_ELEMENT_TEXT
      ? collapsed.slice(0, MAX_ELEMENT_TEXT).trimEnd()
      : collapsed;
  }

  // Each distinct link once, in document order. Past MAX_LINKS, the first half are read
  // from the top and the second from the bottom, because footers, where policy links
  // live, come last.
  private resolvedLinks(base: string | null): PageFacts['links'] {
    const resolved = new Map<string, string | null>();
    const hrefs = this.links.map(({ href }) => {
      let url = resolved.get(href);
      if (url === undefined) {
        url = resolveUrl(href, base);
        resolved.set(href, url);
      }
      return url;
    });
    // Each distinct link, at its first occurrence.
    const firsts = new Map<string, number>();
    hrefs.forEach((href, index) => {
      if (href !== null && !firsts.has(href)) firsts.set(href, index);
    });
    let kept = [...firsts];
    if (kept.length > MAX_LINKS) {
      const half = MAX_LINKS / 2;
      const top = kept.slice(0, half);
      const taken = new Set(top.map(([href]) => href));
      const bottom: [string, number][] = [];
      for (let i = hrefs.length - 1; i >= 0 && bottom.length < half; i--) {
        const href = hrefs[i];
        if (href === null || taken.has(href)) continue;
        taken.add(href);
        bottom.push([href, i]);
      }
      kept = [...top, ...bottom.reverse()];
    }
    return kept.map(([href, index]) => {
      const { start, end } = this.links[index];
      return { href, text: this.rangeText(start, end, null) };
    });
  }

  private resolvedScripts(base: string | null): string[] {
    const scripts: string[] = [];
    for (const src of this.scripts) {
      if (scripts.length === MAX_SCRIPTS) break;
      const url = resolveUrl(src, base);
      if (url !== null) scripts.push(url);
    }
    return scripts;
  }
}

function emptyMetadata(): Metadata {
  return { title: null, description: null, og: new Map(), canonical: null };
}

// Where an element's text sits, given where its parent's sits.
function textKind(parent: TextKind, element: DomElement): TextKind {
  if (parent === 'hidden' || isHidden(element.attribs)) return 'hidden';
  return element.name === 'noscript' ? 'noscript' : parent;
}

function isHidden(attribs: DomElement['attribs']): boolean {
  return (
    attribs.hidden !== undefined ||
    attribs['aria-hidden']?.trim().toLowerCase() === 'true' ||
    (attribs.style !== undefined && displaysNone(attribs.style))
  );
}

// Whether the last `display` declaration of an inline style is `none`.
function displaysNone(style: string): boolean {
  let display: string | null = null;
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    if (declaration.slice(0, colon).trim().toLowerCase() === 'display') {
      display = declaration
        .slice(colon + 1)
        .replace(/!\s*important\s*$/i, '')
        .trim()
        .toLowerCase();
    }
  }
  return display === 'none';
}

function copyAttributes(
  attribs: DomElement['attribs'],
): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [name, value] of Object.entries(attribs)) {
    if (value !== undefined) copy[name] = value;
  }
  return copy;
}

function hasToken(list: string | undefined, token: string): boolean {
  return list !== undefined && list.toLowerCase().split(/\s+/).includes(token);
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function nonBlank(text: string | undefined): string | null {
  const collapsed = collapse(text ?? '');
  return collapsed === '' ? null : collapsed;
}

/** `value` as an absolute http(s) URL resolved against `base`, or null. */
function resolveUrl(
  value: string | null | undefined,
  base: string | null,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, base ?? undefined);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// The URL relative links resolve against: <base href> when it resolves, else the page.
function documentBase(baseHref: string | null, pageUrl: string): string | null {
  const page = resolveUrl(pageUrl, null);
  return resolveUrl(baseHref, page) ?? page;
}
