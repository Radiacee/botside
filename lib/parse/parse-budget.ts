/*
 * htmlparser2 keeps the open elements in an array that it grows with `unshift` and
 * searches with `indexOf`, so its parse time grows with the square of the nesting depth:
 * 80,000 nested <div> take about 2 s, and as many stray end tags under them about 18 s.
 * This module replays htmlparser2 10.1's tokenizer (Tokenizer.js) and element stack
 * (Parser.js) without building anything, to measure that work before the real parse.
 */

/** Units of htmlparser2 stack work (array elements moved or compared) one parse may use. */
const PARSE_BUDGET = 50_000_000;

/**
 * `html` itself when htmlparser2 can parse it within `budget`; otherwise the document cut
 * just before the tag that would run over, so a hostile page is read up to that point.
 * Ordinary pages, even 2 MB ones with deep nesting, use a few percent of the budget.
 */
export function affordablePrefix(
  html: string,
  budget: number = PARSE_BUDGET,
): string {
  const end = scan(html, new ElementStack(), budget, null);
  return end === html.length ? html : html.slice(0, end);
}

/**
 * The depth at which htmlparser2 places each element of `html`, in document order, so
 * tests can check this mirror against the real parser.
 */
export function elementDepths(html: string): number[] {
  const depths: number[] = [];
  scan(html, new ElementStack(), Infinity, depths);
  return depths;
}

/* htmlparser2's element rules (Parser.js) */

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'basefont',
  'br',
  'col',
  'command',
  'embed',
  'frame',
  'hr',
  'img',
  'input',
  'isindex',
  'keygen',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const P = new Set(['p']);
const FORM_ELEMENTS = new Set([
  'input',
  'option',
  'optgroup',
  'select',
  'button',
  'datalist',
  'textarea',
]);
const DD_DT = new Set(['dd', 'dt']);
const RT_RP = new Set(['rt', 'rp']);
const TABLE_SECTIONS = new Set(['thead', 'tbody']);

// The open elements a start tag closes while they are the current element.
const IMPLIES_CLOSE = new Map<string, ReadonlySet<string>>([
  ['tr', new Set(['tr', 'th', 'td'])],
  ['th', new Set(['th'])],
  ['td', new Set(['thead', 'th', 'td'])],
  ['body', new Set(['head', 'link', 'script'])],
  ['li', new Set(['li'])],
  ['option', new Set(['option'])],
  ['optgroup', new Set(['optgroup', 'option'])],
  ['dd', DD_DT],
  ['dt', DD_DT],
  ['rt', RT_RP],
  ['rp', RT_RP],
  ['tbody', TABLE_SECTIONS],
  ['tfoot', TABLE_SECTIONS],
  ...['select', 'input', 'output', 'button', 'datalist', 'textarea'].map(
    (name) => [name, FORM_ELEMENTS] as const,
  ),
  ...[
    'p',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'address',
    'article',
    'aside',
    'blockquote',
    'details',
    'div',
    'dl',
    'fieldset',
    'figcaption',
    'figure',
    'footer',
    'form',
    'header',
    'hr',
    'main',
    'nav',
    'ol',
    'pre',
    'section',
    'table',
    'ul',
  ].map((name) => [name, P] as const),
]);

// In foreign content (SVG and MathML) `/>` closes an element; integration points switch
// back to HTML rules.
const FOREIGN_ELEMENTS = new Set(['math', 'svg']);
const INTEGRATION_POINTS = new Set([
  'mi',
  'mo',
  'mn',
  'ms',
  'mtext',
  'annotation-xml',
  'foreignobject',
  'desc',
  'title',
]);

/* htmlparser2's tokenizer rules (Tokenizer.js) */

// Elements whose content is text up to their end tag.
const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'title',
  'textarea',
  'xmp',
]);

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const BANG = 0x21;
const QUESTION_MARK = 0x3f;
const DASH = 0x2d;
const OPEN_BRACKET = 0x5b;
const EQUALS = 0x3d;
const DOUBLE_QUOTE = 0x22;
const SINGLE_QUOTE = 0x27;

function isWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x09 || c === 0x0c || c === 0x0d;
}

function isEndOfTagSection(c: number): boolean {
  return c === SLASH || c === GT || isWhitespace(c);
}

function isAsciiAlpha(c: number): boolean {
  return (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a);
}

/** The index just past the next `needle` at or after `from`, or the end of `html`. */
function after(html: string, needle: string, from: number): number {
  const at = html.indexOf(needle, from);
  return at < 0 ? html.length : at + needle.length;
}

/** htmlparser2's open elements, with the cost of keeping them. */
class ElementStack {
  cost = 0;
  private readonly names: string[] = [];
  private readonly openCounts = new Map<string, number>();
  private readonly foreignContext: boolean[] = [false];

  /** Opens `name` and returns the depth of the new element. */
  open(name: string): number {
    const closes = IMPLIES_CLOSE.get(name);
    while (closes !== undefined) {
      const current = this.current();
      if (current === undefined || !closes.has(current)) break;
      this.pop();
      this.cost += 1;
    }
    const depth = this.names.length;
    if (VOID_ELEMENTS.has(name)) {
      this.cost += 1;
      return depth;
    }
    // `unshift` moves every open element.
    this.cost += depth + 1;
    if (FOREIGN_ELEMENTS.has(name) || INTEGRATION_POINTS.has(name)) {
      this.cost += this.foreignContext.length;
      this.foreignContext.push(FOREIGN_ELEMENTS.has(name));
    }
    this.names.push(name);
    this.openCounts.set(name, (this.openCounts.get(name) ?? 0) + 1);
    return depth;
  }

  /** A `/>` start tag: it ends the element only in foreign content. */
  selfClose(name: string): void {
    if (this.foreignContext.at(-1) && this.current() === name) this.pop();
  }

  /**
   * Closes the innermost open `name`. Returns the depth of the element an end tag
   * creates on its own (`</p>` and `</br>` without an open one), or null.
   */
  close(name: string): number | null {
    if (FOREIGN_ELEMENTS.has(name) || INTEGRATION_POINTS.has(name)) {
      this.foreignContext.pop();
    }
    const depth = this.names.length;
    if (VOID_ELEMENTS.has(name)) {
      this.cost += 1;
      return name === 'br' ? depth : null;
    }
    if ((this.openCounts.get(name) ?? 0) > 0) {
      let closed: string | undefined;
      do {
        closed = this.pop();
        this.cost += 1;
      } while (closed !== undefined && closed !== name);
      return null;
    }
    // `indexOf` searched every open element in vain.
    this.cost += depth + 1;
    if (name !== 'p') return null;
    this.cost += depth + 1;
    return depth;
  }

  private current(): string | undefined {
    return this.names.at(-1);
  }

  private pop(): string | undefined {
    const name = this.names.pop();
    if (name !== undefined) {
      this.openCounts.set(name, (this.openCounts.get(name) ?? 1) - 1);
    }
    return name;
  }
}

/**
 * Reads the tags of `html` as htmlparser2's tokenizer does and replays them on `stack`.
 * Returns the index of the tag at which the stack's cost first exceeds `budget`, or the
 * length of `html`. Records element depths in `depths` when given.
 */
function scan(
  html: string,
  stack: ElementStack,
  budget: number,
  depths: number[] | null,
): number {
  const length = html.length;
  let index = 0;
  while (index < length) {
    const tagStart = html.indexOf('<', index);
    if (tagStart < 0 || tagStart + 1 >= length) break;
    const next = tagStart + 1;
    const c = html.charCodeAt(next);

    if (c === BANG) {
      index = afterDeclaration(html, next + 1);
      continue;
    }
    if (c === QUESTION_MARK) {
      index = after(html, '>', next + 1);
      continue;
    }

    if (c === SLASH) {
      // An end tag. Whitespace before its name is skipped, and only `>` or whitespace
      // ends the name.
      let nameStart = next + 1;
      while (nameStart < length && isWhitespace(html.charCodeAt(nameStart))) {
        nameStart++;
      }
      if (nameStart >= length) break;
      const first = html.charCodeAt(nameStart);
      if (first === GT) {
        index = nameStart + 1;
        continue;
      }
      if (!isAsciiAlpha(first)) {
        index = after(html, '>', nameStart + 1);
        continue;
      }
      let nameEnd = nameStart + 1;
      while (nameEnd < length) {
        const d = html.charCodeAt(nameEnd);
        if (d === GT || isWhitespace(d)) break;
        nameEnd++;
      }
      if (nameEnd >= length) break;
      const created = stack.close(html.slice(nameStart, nameEnd).toLowerCase());
      if (stack.cost > budget) return tagStart;
      if (created !== null) depths?.push(created);
      index = after(html, '>', nameEnd);
      continue;
    }

    if (!isAsciiAlpha(c)) {
      // A `<` that starts no tag is text.
      index = next;
      continue;
    }

    // A start tag. The element opens when its name ends, before its attributes.
    let nameEnd = next + 1;
    while (nameEnd < length && !isEndOfTagSection(html.charCodeAt(nameEnd))) {
      nameEnd++;
    }
    if (nameEnd >= length) break;
    const name = html.slice(next, nameEnd).toLowerCase();
    const depth = stack.open(name);
    if (stack.cost > budget) return tagStart;
    const tagEnd = endOfStartTag(html, nameEnd);
    if (tagEnd === null) break;
    depths?.push(depth);
    if (tagEnd.selfClosing) {
      stack.selfClose(name);
      index = tagEnd.index + 1;
      continue;
    }
    if (!RAW_TEXT_ELEMENTS.has(name)) {
      index = tagEnd.index + 1;
      continue;
    }
    const endTag = rawTextEnd(html, tagEnd.index + 1, name);
    if (endTag === null) break;
    stack.close(name);
    if (stack.cost > budget) return endTag.start;
    index = after(html, '>', endTag.nameEnd);
  }
  return length;
}

/** The index just past a `<!` construct whose `!` precedes `start`. */
function afterDeclaration(html: string, start: number): number {
  const length = html.length;
  if (start >= length) return length;
  const c = html.charCodeAt(start);
  if (c === OPEN_BRACKET) {
    // `<![CDATA[` runs to `]]>`; at the first mismatch it is a declaration instead.
    const marker = 'CDATA[';
    for (let i = 0; i < marker.length; i++) {
      const at = start + 1 + i;
      if (at >= length) return length;
      if (html.charCodeAt(at) !== marker.charCodeAt(i)) {
        return after(html, '>', at);
      }
    }
    return after(html, ']]>', start + 1 + marker.length);
  }
  if (c === DASH) {
    const second = start + 1;
    if (second >= length) return length;
    if (html.charCodeAt(second) !== DASH) return after(html, '>', second + 1);
    // A comment ends at the first `-->`, and its opening dashes count: `<!-->` and
    // `<!--->` are complete comments.
    const body = second + 1;
    if (html.startsWith('>', body)) return body + 1;
    if (html.startsWith('->', body)) return body + 2;
    return after(html, '-->', body);
  }
  // Any other declaration ends at the first `>` after the character that follows `!`.
  return after(html, '>', start + 1);
}

const BEFORE_ATTRIBUTE_NAME = 0;
const IN_ATTRIBUTE_NAME = 1;
const AFTER_ATTRIBUTE_NAME = 2;
const BEFORE_ATTRIBUTE_VALUE = 3;
const IN_UNQUOTED_VALUE = 4;
const IN_SELF_CLOSING_TAG = 5;

/**
 * Where a start tag whose name ends at `from` closes: the index of its `>`, and whether
 * `/>` closed it. Quotes count only around attribute values. Null at the end of `html`.
 */
function endOfStartTag(
  html: string,
  from: number,
): { index: number; selfClosing: boolean } | null {
  let state = BEFORE_ATTRIBUTE_NAME;
  for (let i = from; i < html.length; i++) {
    const c = html.charCodeAt(i);
    switch (state) {
      case BEFORE_ATTRIBUTE_NAME:
        if (c === GT) return { index: i, selfClosing: false };
        if (c === SLASH) state = IN_SELF_CLOSING_TAG;
        else if (!isWhitespace(c)) state = IN_ATTRIBUTE_NAME;
        break;
      case IN_SELF_CLOSING_TAG:
        if (c === GT) return { index: i, selfClosing: true };
        if (!isWhitespace(c)) {
          state = BEFORE_ATTRIBUTE_NAME;
          i--;
        }
        break;
      case IN_ATTRIBUTE_NAME:
        if (c === EQUALS || isEndOfTagSection(c)) {
          state = AFTER_ATTRIBUTE_NAME;
          i--;
        }
        break;
      case AFTER_ATTRIBUTE_NAME:
        if (c === EQUALS) {
          state = BEFORE_ATTRIBUTE_VALUE;
        } else if (c === SLASH || c === GT) {
          state = BEFORE_ATTRIBUTE_NAME;
          i--;
        } else if (!isWhitespace(c)) {
          state = IN_ATTRIBUTE_NAME;
        }
        break;
      case BEFORE_ATTRIBUTE_VALUE:
        if (c === DOUBLE_QUOTE || c === SINGLE_QUOTE) {
          const close = html.indexOf(String.fromCharCode(c), i + 1);
          if (close < 0) return null;
          i = close;
          state = BEFORE_ATTRIBUTE_NAME;
        } else if (!isWhitespace(c)) {
          state = IN_UNQUOTED_VALUE;
          i--;
        }
        break;
      case IN_UNQUOTED_VALUE:
        if (c === GT || isWhitespace(c)) {
          state = BEFORE_ATTRIBUTE_NAME;
          i--;
        }
        break;
    }
  }
  return null;
}

/**
 * The end tag of a raw-text element whose content starts at `from`: where its `</` starts
 * and where its name ends. Like htmlparser2 it compares `c | 0x20`, so control characters
 * 0x1C and 0x0F also match `<` and `/`, and outside <title> it jumps from `<` to `<`.
 */
function rawTextEnd(
  html: string,
  from: number,
  name: string,
): { start: number; nameEnd: number } | null {
  const sequence = `</${name}`;
  const skipsToLt = name !== 'title';
  let matched = 0;
  for (let i = from; i < html.length; i++) {
    const c = html.charCodeAt(i);
    if (matched === sequence.length) {
      if (c === GT || isWhitespace(c)) {
        return { start: i - sequence.length, nameEnd: i };
      }
      matched = 0;
    }
    if ((c | 0x20) === sequence.charCodeAt(matched)) {
      matched++;
    } else if (matched > 0) {
      matched = c === LT ? 1 : 0;
    } else if (skipsToLt) {
      const lt = html.indexOf('<', i + 1);
      if (lt < 0) return null;
      i = lt;
      matched = 1;
    }
  }
  return null;
}
