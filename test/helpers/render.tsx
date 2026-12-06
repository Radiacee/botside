import { load, type CheerioAPI } from 'cheerio';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** Markup that runs, loads or embeds something. */
const ACTIVE_ELEMENTS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'img',
  'picture',
  'video',
  'audio',
  'link',
  'base',
  'meta',
  'style',
]);
const URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'srcdoc'];
const ACTIVE_SCHEME = /^(?:javascript|data|vbscript):/i;
const CODE_BLOCK = '[data-ui="code-block"]';

/** A synchronous component tree as static markup, loaded as a fragment (no html, head or body). */
export function renderHtml(node: ReactElement): CheerioAPI {
  return load(renderToStaticMarkup(node), null, false);
}

/**
 * One line for each thing in the markup that can run or load something: an active element,
 * an event handler attribute, a URL attribute with a `javascript:`, `data:` or `vbscript:`
 * value, or a `style` attribute outside a code block. `[]` when the markup is inert.
 */
export function inertProblems($: CheerioAPI): string[] {
  const problems: string[] = [];
  for (const element of elementsOf($)) {
    const tag = element.tagName;
    if (ACTIVE_ELEMENTS.has(tag)) problems.push(`a <${tag}> element`);
    for (const [name, value] of Object.entries(element.attribs)) {
      const attribute = name.toLowerCase();
      if (attribute.startsWith('on')) {
        problems.push(`the event handler ${name} on <${tag}>`);
      } else if (
        URL_ATTRIBUTES.includes(attribute) &&
        ACTIVE_SCHEME.test(value.trim())
      ) {
        problems.push(`${name}="${value}" on <${tag}>`);
      } else if (
        attribute === 'style' &&
        $(element.node).closest(CODE_BLOCK).length === 0
      ) {
        problems.push(`a style attribute on <${tag}> outside a code block`);
      }
    }
  }
  return problems;
}

// The elements of the markup, in document order, with their tag names and attributes.
function elementsOf($: CheerioAPI) {
  return $('*')
    .toArray()
    .flatMap((node) =>
      'attribs' in node && 'tagName' in node
        ? [{ tagName: node.tagName, attribs: node.attribs, node }]
        : [],
    );
}
