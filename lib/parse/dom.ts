import { load } from 'cheerio/slim';
import { affordablePrefix } from './parse-budget';

/* The parts of htmlparser2's nodes (domhandler) that the parsers read. */

export interface DomElement {
  type: 'tag' | 'script' | 'style';
  name: string;
  attribs: Readonly<Record<string, string | undefined>>;
  children: DomNode[];
}
interface DomText {
  type: 'text';
  data: string;
}
/** Comments, doctypes and CDATA sections, which the parsers skip. */
interface DomOther {
  type: 'comment' | 'directive' | 'cdata';
}
export type DomNode = DomElement | DomText | DomOther;
export interface DomRoot {
  type: 'root';
  children: DomNode[];
}

/**
 * Elements whose content is not part of the page: a <template> is never rendered, and SVG
 * is foreign markup with its own <title> and <a>.
 */
export const SKIPPED_ELEMENTS: ReadonlySet<string> = new Set([
  'template',
  'svg',
]);

/**
 * Parses untrusted HTML the way a crawler that runs no JavaScript reads it: <noscript>
 * content is markup, and nothing is run or fetched. It uses cheerio's htmlparser2 backend
 * (`cheerio/slim`), because parse5, cheerio's default, is quadratic in the nesting depth;
 * a page too deeply nested for the parse budget is read up to where the budget runs out.
 * A leading byte order mark is dropped, as decoding does.
 */
export function parseHtml(html: string): DomRoot {
  const markup = affordablePrefix(html.replace(/^\uFEFF/, ''));
  return load(markup).root()[0] as unknown as DomRoot;
}

export function isElement(node: DomNode): node is DomElement {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

/** The text directly inside `element`: all of it for <title>, <script> and <style>. */
export function ownText(element: DomElement): string {
  let text = '';
  for (const child of element.children) {
    if (child.type === 'text') text += child.data;
  }
  return text;
}

/**
 * Visits the nodes under `root` in document order. `enter` sees every node and returns
 * false to skip an element's children; `leave` sees every element after its children.
 * The walk keeps its own stack, so deep nesting cannot overflow the call stack.
 */
export function walk(
  root: DomRoot,
  enter: (node: DomNode) => boolean | void,
  leave?: (element: DomElement) => void,
): void {
  const frames: {
    element: DomElement | null;
    children: DomNode[];
    next: number;
  }[] = [{ element: null, children: root.children, next: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame.next === frame.children.length) {
      frames.pop();
      if (frame.element) leave?.(frame.element);
      continue;
    }
    const node = frame.children[frame.next++];
    const descend = enter(node) !== false;
    if (!isElement(node)) continue;
    if (descend) {
      frames.push({ element: node, children: node.children, next: 0 });
    } else {
      leave?.(node);
    }
  }
}
