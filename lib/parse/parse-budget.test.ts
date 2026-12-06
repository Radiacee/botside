import { load } from 'cheerio/slim';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { affordablePrefix, elementDepths } from './parse-budget';

// The version of package `name` whose files include `file`.
function packageVersion(file: string, name: string): string {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (!existsSync(manifest)) continue;
    const found = JSON.parse(readFileSync(manifest, 'utf8')) as {
      name?: string;
      version?: string;
    };
    if (found.name === name && found.version) return found.version;
  }
  throw new Error(`No package.json of ${name} holds ${file}`);
}

interface TreeNode {
  attribs?: Record<string, string>;
  children?: TreeNode[];
}

// The depth of every element htmlparser2 builds, in document order.
function domDepths(html: string): number[] {
  const depths: number[] = [];
  const visit = (nodes: readonly TreeNode[], depth: number): void => {
    for (const node of nodes) {
      if (!node.attribs) continue;
      depths.push(depth);
      visit(node.children ?? [], depth + 1);
    }
  };
  const root = load(html).root()[0] as unknown as TreeNode;
  visit(root.children ?? [], 0);
  return depths;
}

// A small seeded generator (mulberry32), so every run builds the same documents.
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tags that nest, close implicitly or switch the tokenizer into raw text, and pieces of
// comments, declarations, attributes and end tags.
const FRAGMENTS = [
  ...`<div> </div> <p> </p> <li> </li> <ul> </ul> <table> <tr> <td> <th> <tbody>
    <thead> <tfoot> <span> </span> <b> </b> <br> </br> <img/> <input> <hr/>
    <a> </a> <svg> </svg> <path/> <g> </g> <math> </math> <mi> </mi> <mi/>
    <foreignObject> <desc> </desc> <title> </title> <script> </script> <script/>
    <style> </style> <textarea> </textarea> <xmp> </xmp> <SCRIPT> </SCRIPT>
    <sCrIpT> <scriptx> <select> <option> <optgroup> <button> <dd> <dt> <rt> <rp>
    <h1> <h2> </h1> <body> <head> </head> <html> <form> <pre> <!-- --> --!>
    <!----> <!--> <!---> <![CDATA[ ]]> <!x> <!> <!-x> <? < > / /> " ' = a text
    &amp; & &lt; </3> </> </div/> <div/> <<div> <scr ipt> </scr x=">" - ] [ !`.split(
    /\s+/,
  ),
  ' ',
  '\n',
  '\t',
  '\x1c',
  '\x0f',
  '\x1c\x0fscript>',
  '</script ',
  '< div>',
  '</ div>',
  '<!DOCTYPE html>',
  '<?php ?>',
  '<a href="/x">',
  '<a b="c>d">',
  "<a b='c>d'>",
  '<a b"c>',
  '<a b=c>d>',
  '<a\n',
].filter((fragment) => fragment !== '');

// Tag names are built letter by letter: a known name, then up to two random letter edits
// and random case, so the fuzz forms near-misses such as <tmp>, <xitle> or <scrip>.
const NAMES = [
  'script',
  'style',
  'title',
  'textarea',
  'xmp',
  'div',
  'p',
  'li',
  'td',
  'tr',
  'table',
  'svg',
  'math',
  'mi',
  'desc',
  'foreignobject',
  'b',
  'br',
  'select',
  'option',
  'body',
  'head',
  'a',
  'h1',
];
const LETTERS = 'stxiempcrylaobdv';

function pick<T>(next: () => number, items: ArrayLike<T>): T {
  return items[Math.floor(next() * items.length)];
}

function randomName(next: () => number): string {
  const letters = [...pick(next, NAMES)];
  for (let edits = Math.floor(next() * 3); edits > 0; edits--) {
    const at = Math.floor(next() * letters.length);
    const letter = pick(next, LETTERS);
    const edit = next();
    if (edit < 0.5) letters[at] = letter;
    else if (edit < 0.8) letters.splice(at, 0, letter);
    else if (letters.length > 1) letters.splice(at, 1);
  }
  return letters.map((c) => (next() < 0.25 ? c.toUpperCase() : c)).join('');
}

function randomTag(next: () => number): string {
  const name = randomName(next);
  const form = next();
  if (form < 0.45) return `<${name}>`;
  if (form < 0.8) return `</${name}>`;
  if (form < 0.9) return `<${name}/>`;
  return `<${name} a="b">`;
}

function randomDocument(next: () => number): string {
  const length = 1 + Math.floor(next() * 60);
  let html = '';
  for (let i = 0; i < length; i++) {
    html += next() < 0.5 ? randomTag(next) : pick(next, FRAGMENTS);
  }
  return html;
}

describe('elementDepths', () => {
  it.each([
    '<p>one<p>two<div>three</div>',
    '<ul><li>a<li>b</ul><table><tr><td>1<td>2<tr><td>3</table>',
    '<select><option>a<option>b<optgroup><option>c</select>',
    '<svg><path/><g/><circle></circle></svg><div/><span>x</span>',
    '<math><mi/><mo>x</mo></math>',
    '<div></span></p></br></div>',
    '<script><div></script ><div>',
    '<title><b></title><b>',
    '<script>\x1c/script><div>',
    '<!--<div>--><div><!--><div><!---><div>',
    '<![CDATA[<div>]]><div><![CDAX<div>',
    '<!x<div>><div><!-<div>><?<div>><div>',
    '</ div><div></3<div>><div></div/><div>',
    '<a b"c><div><a b=">"><div>',
    '<script/><div></script><div>',
    // htmlparser2 picks the raw-text end tag from a name's first two letters.
    '<tmp><div></div></xmp><div>',
    '<TMP><div></XMP><div>',
    '<tmp></tmp></xmp><tmp></tmp></xmp><tmp></tmp></xmp>',
    '<xitle><div></title><div>',
    '<XiTlE><div></TITLE><div>',
    '<svg><xitle></title><path/></svg>',
    '<xextarea><div></textarea><div>',
    '<XEXTAREA><div></TextArea><div>',
  ])('places every element where htmlparser2 does: %j', (html) => {
    expect(elementDepths(html)).toEqual(domDepths(html));
  });

  it('agrees with htmlparser2 on random tag soup', () => {
    const next = seeded(20261205);
    let impostors = 0;
    for (let i = 0; i < 5_000; i++) {
      const html = randomDocument(next);
      if (/<(?:tmp|xitle|xextarea)[\s/>]/i.test(html)) impostors++;
      expect(elementDepths(html), JSON.stringify(html)).toEqual(
        domDepths(html),
      );
    }
    // The generator does form names that are raw text only by their first two letters.
    expect(impostors).toBeGreaterThan(10);
  });
});

describe('affordablePrefix', () => {
  it('returns an ordinary document whole', () => {
    const html =
      '<!doctype html><html><head><title>Shop</title></head><body>' +
      '<main><ul><li><a href="/a">A</a></li><li>B</li></ul></main></body></html>';
    expect(affordablePrefix(html)).toBe(html);
  });

  it('cuts a deeply nested document before the tag that runs over the budget', () => {
    // Opening the k-th nested <div> costs k, so 44 of them cost 990 and the 45th 1,035.
    expect(affordablePrefix('<div>'.repeat(100), 1_000)).toBe(
      '<div>'.repeat(44),
    );
  });

  it('counts end tags that search the whole stack for a match', () => {
    // 10 nested <div> cost 55; each stray </span> searches all 10 and costs 11.
    const html = '<div>'.repeat(10) + '</span>'.repeat(100);
    expect(affordablePrefix(html, 200)).toBe(
      '<div>'.repeat(10) + '</span>'.repeat(13),
    );
  });

  it.each([
    ['a comment', '<!--', '-->'],
    ['CDATA', '<![CDATA[', ']]>'],
    ['a script', '<script>', '</script>'],
    ['a style sheet', '<style>', '</style>'],
    ['a title', '<title>', '</title>'],
    ['a text area', '<textarea>', '</textarea>'],
    ['a <tmp>, read up to </xmp>', '<tmp>', '</xmp>'],
    ['an <xitle>, read up to </title>', '<xitle>', '</title>'],
    ['an <xextarea>, read up to </textarea>', '<xextarea>', '</textarea>'],
  ])('charges nothing for tags inside %s', (_, open, close) => {
    const html = `${open}${'<div>'.repeat(1_000)}${close}<p>after</p>`;
    expect(affordablePrefix(html, 100)).toBe(html);
  });

  it('cuts a hostile document under the default budget', () => {
    const html = '<div>'.repeat(200_000);
    const prefix = affordablePrefix(html);
    expect(prefix.length).toBeGreaterThan(0);
    expect(prefix.length).toBeLessThan(html.length);
    expect(html.startsWith(prefix)).toBe(true);
  });
});

describe('the htmlparser2 the guard reads with', () => {
  it('is the version cheerio parses with, pinned exactly', () => {
    const require = createRequire(import.meta.url);
    const own = packageVersion(require.resolve('htmlparser2'), 'htmlparser2');
    const cheerios = createRequire(require.resolve('cheerio')).resolve(
      'htmlparser2',
    );
    expect(own).toBe(packageVersion(cheerios, 'htmlparser2'));
    const project = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(project.dependencies.htmlparser2).toBe(own);
  });
});
