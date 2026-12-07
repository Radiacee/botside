import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoPath } from '@/test/helpers/repo';
import { TOKENS } from './tokens';

// app/globals.css, read as text: the tokens it declares must be those of TOKENS, and the
// motion, print and no-script rules of the design language must be there.
const CSS = readFileSync(repoPath('app/globals.css'), 'utf8');

describe('app/globals.css', () => {
  it('declares every token value once, as in TOKENS (print remaps by var())', () => {
    // Scope: the pattern matches only a hex value (`--color-x: #…;`), the only form TOKENS
    // holds. A token declared as rgb(), a name or a var() would not match and would fail
    // here as missing; the remaps in print are var()s on purpose and are not counted.
    for (const [name, value] of Object.entries(TOKENS)) {
      const declarations = [
        ...CSS.matchAll(new RegExp(`--color-${name}\\s*:\\s*(#[^;]+);`, 'g')),
      ];
      expect(declarations, name).toHaveLength(1);
      expect(declarations[0][1].trim().toLowerCase(), name).toBe(value);
    }
  });

  it('declares no colour property that is not a token', () => {
    const names = [...CSS.matchAll(/--color-([\w-]+)\s*:/g)].map(
      ([, name]) => name,
    );
    // `--color-*: initial` clears the default palette and is not a token.
    const extra = names.filter((name) => !Object.hasOwn(TOKENS, name));
    expect(extra).toEqual([]);
    expect(CSS).toMatch(/--color-\*\s*:\s*initial\s*;/);
  });

  it('has only the two bot-panel animations', () => {
    const keyframes = [...CSS.matchAll(/@keyframes\s+([\w-]+)/g)].map(
      ([, name]) => name,
    );
    expect(keyframes.toSorted()).toEqual(['reveal', 'scanline']);
  });

  it('holds the print, disclosure, no-script and motion rules', () => {
    expect(CSS).toContain('@media print');
    expect(CSS).toContain('details::details-content');
    expect(CSS).toContain('@media (scripting: none)');
    expect(CSS).toContain('@media (prefers-reduced-motion: no-preference)');
  });

  it('starts every animation under prefers-reduced-motion: no-preference', () => {
    // Each `animation` declaration sits in the one no-preference block.
    const block = motionBlock(CSS);
    const outside = CSS.replace(block, '');
    expect(outside).not.toMatch(/(?<![\w-])animation(?:-name)?\s*:/);
    expect(block).toMatch(/animation\s*:/);
  });

  it('keeps the empty copy status in the accessibility tree', () => {
    expect(CSS).not.toMatch(/\[role='status'\]:empty\s*\{\s*display:\s*none/);
    expect(CSS).toMatch(/clip-path:\s*inset\(50%\)/);
  });

  it('gives inline code on the bot side the bot colours', () => {
    expect(CSS).toContain("[data-ui='bot-panel'] :not(pre) > code");
    expect(CSS).toContain("[data-ui='chip'] code");
  });

  it('breaks long inline code instead of widening the page', () => {
    expect(blockAt(CSS, ':not(pre) > code {')).toMatch(
      /overflow-wrap:\s*anywhere;/,
    );
  });

  it('wraps a citation between its sources, never inside one', () => {
    // A citation of six sources on one unbreakable line widened the robots.txt tool past a
    // 390-pixel screen; each source name stays whole.
    expect(blockAt(CSS, "[data-ui='cite'] {")).not.toMatch(/white-space:/);
    expect(blockAt(CSS, "[data-ui='cite'] a {")).toMatch(
      /white-space:\s*nowrap;/,
    );
    // The separator ends the source before it, so a line never starts with one.
    expect(CSS).not.toContain("[data-ui='cite'] a + a::before");
    expect(
      blockAt(CSS, "[data-ui='cite'] a:not(:last-child)::after {"),
    ).toMatch(/content:\s*'; '/);
  });

  it('hides an action bar that holds only the print button when scripting is off', () => {
    expect(blockAt(CSS, '@media (scripting: none)')).toContain(
      "[data-ui='report-actions'][data-print-only]",
    );
  });

  it('keeps headings with what follows them in print', () => {
    expect(blockAt(CSS, '@media print')).toMatch(
      /h2,\s*h3\s*\{\s*break-after:\s*avoid;/,
    );
  });

  it('draws no tab divider before the first tab of a row', () => {
    // No `li + li` rule, which would draw one before the first tab of a wrapped row.
    expect(CSS).not.toContain("[data-ui='tabs'] li + li");
    expect(blockAt(CSS, "[data-ui='tabs'] ul {")).toMatch(/clip-path:/);
  });

  it('remaps the bot-side tokens to paper colours in print', () => {
    const print = blockAt(CSS, '@media print');
    for (const [token, paper] of [
      ['signal', 'signal-ink'],
      ['bot-fg', 'ink'],
      ['bot-dim', 'ink-2'],
      ['bot-warn', 'warn-ink'],
      ['bot-fail', 'fail-ink'],
      ['bot-rule', 'ink'],
      ['code-soft', 'ink'],
      ['code-punct', 'ink'],
    ]) {
      expect(print, token).toMatch(
        new RegExp(`--color-${token}:\\s*var\\(--color-${paper}\\);`),
      );
    }
  });

  it('keeps decorative generated content out of accessible names', () => {
    // Every non-empty `content` string is followed by `/ ''`, except counters and attr().
    const loud = [...CSS.matchAll(/content:\s*('[^']+')\s*(\/\s*''|attr)?/g)]
      .filter(([, , silent]) => silent === undefined)
      .map(([, text]) => text);
    expect(loud).toEqual([]);
  });

  it('has no gradient, shadow, blur or other import', () => {
    expect(CSS).not.toContain('gradient(');
    expect(CSS).not.toContain('box-shadow');
    expect(CSS).not.toContain('blur(');
    const imports = [...CSS.matchAll(/@import\s+([^;]+);/g)].map(([, what]) =>
      what.trim(),
    );
    expect(imports).toEqual(["'tailwindcss'"]);
  });
});

/** The text of the `@media (prefers-reduced-motion: no-preference) { … }` block. */
function motionBlock(css: string): string {
  return blockAt(css, '@media (prefers-reduced-motion: no-preference)');
}

/** The text of the first block that starts with `prelude`, braces included. */
function blockAt(css: string, prelude: string): string {
  const start = css.indexOf(prelude);
  if (start === -1) return '';
  let depth = 0;
  for (let index = css.indexOf('{', start); index < css.length; index++) {
    if (css[index] === '{') depth++;
    if (css[index] === '}' && --depth === 0) {
      return css.slice(start, index + 1);
    }
  }
  return css.slice(start);
}
