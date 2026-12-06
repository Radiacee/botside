import { Tokenizer, type TokenizerCallbacks } from 'htmlparser2';

/*
 * htmlparser2 keeps the open elements in an array that it grows with `unshift` and
 * searches with `indexOf`, so its parse time grows with the square of the nesting depth:
 * 80,000 nested <div> take about 2 s, and as many stray end tags under them about 18 s.
 * This module runs htmlparser2's own tokenizer over a document and mirrors the parser's
 * element stack (Parser.js in htmlparser2 10.1) without building anything, to measure
 * that work before the real parse.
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
  const end = new Replay(html, budget, null).run();
  return end === html.length ? html : html.slice(0, end);
}

/**
 * The depth at which htmlparser2 places each element of `html`, in document order, so
 * tests can check this mirror against the real parser.
 */
export function elementDepths(html: string): number[] {
  const depths: number[] = [];
  new Replay(html, Infinity, depths).run();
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
 * Replays the tokenizer events of `html` on an ElementStack. The events come from
 * htmlparser2's own Tokenizer with the options cheerio/slim parses with, so tag
 * boundaries, raw text and every other tokenizer rule are the parser's by construction.
 */
class Replay implements TokenizerCallbacks {
  private readonly stack = new ElementStack();
  private readonly tokenizer: Tokenizer;
  private end: number;
  private stopped = false;
  // The start tag being read, and the depth its element opens at.
  private tagName = '';
  private tagDepth = 0;

  constructor(
    private readonly html: string,
    private readonly budget: number,
    private readonly depths: number[] | null,
  ) {
    this.end = html.length;
    this.tokenizer = new Tokenizer(
      { xmlMode: false, decodeEntities: true },
      this,
    );
  }

  /** The index of the tag at which the budget ran out, or the length of the HTML. */
  run(): number {
    this.tokenizer.write(this.html);
    this.tokenizer.end();
    return this.end;
  }

  onopentagname(start: number, endIndex: number): void {
    if (this.stopped) return;
    this.tagName = this.html.slice(start, endIndex).toLowerCase();
    this.tagDepth = this.stack.open(this.tagName);
    // A start tag's name follows its `<` directly.
    if (this.stack.cost > this.budget) this.stop(start - 1);
  }

  onopentagend(): void {
    if (!this.stopped) this.depths?.push(this.tagDepth);
  }

  onselfclosingtag(): void {
    if (this.stopped) return;
    this.depths?.push(this.tagDepth);
    this.stack.selfClose(this.tagName);
  }

  onclosetag(start: number, endIndex: number): void {
    if (this.stopped) return;
    const name = this.html.slice(start, endIndex).toLowerCase();
    const created = this.stack.close(name);
    // Whitespace may come between `</` and the name; cutting at the last `<` before the
    // name never keeps the tag.
    if (this.stack.cost > this.budget) {
      this.stop(this.html.lastIndexOf('<', start));
    } else if (created !== null) {
      this.depths?.push(created);
    }
  }

  // Text, attributes, comments and declarations leave the element stack alone.
  onattribdata(): void {}
  onattribentity(): void {}
  onattribend(): void {}
  onattribname(): void {}
  oncdata(): void {}
  oncomment(): void {}
  ondeclaration(): void {}
  onend(): void {}
  onprocessinginstruction(): void {}
  ontext(): void {}
  ontextentity(): void {}

  private stop(at: number): void {
    this.stopped = true;
    this.end = Math.max(0, at);
    this.tokenizer.pause();
  }
}
