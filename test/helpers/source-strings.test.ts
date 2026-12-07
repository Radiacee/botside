import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO_ROOT, repoPath } from './repo';
import {
  hasDirective,
  jsxAttribute,
  jsxAttributes,
  lineOf,
  sourceFiles,
  sourceStrings,
} from './source-strings';

const SCRATCH = mkdtempSync(join(tmpdir(), 'botside-source-strings-'));
afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

/** Writes `source` to a scratch file and returns its absolute path. */
function scratch(name: string, source: string): string {
  const file = join(SCRATCH, name);
  writeFileSync(file, source);
  return file;
}

describe('repoPath', () => {
  it('points into the repository whatever the working directory', () => {
    expect(repoPath('package.json')).toBe(join(REPO_ROOT, 'package.json'));
    expect(REPO_ROOT.endsWith('/')).toBe(false);
  });
});

describe('sourceFiles', () => {
  it('lists repository-relative source files, sorted, without tests', () => {
    const files = sourceFiles(['lib/report']);
    expect(files).toContain('lib/report/labels.ts');
    expect(files).toContain('lib/report/view-types.ts');
    expect(files.some((file) => file.includes('.test.'))).toBe(false);
    expect(files).toEqual([...files].sort());
  });

  it('takes a single file, an extension filter and a folder that does not exist', () => {
    expect(sourceFiles(['lib/pages.ts', 'no-such-folder'])).toEqual([
      'lib/pages.ts',
    ]);
    expect(sourceFiles(['app'], ['.tsx'])).toContain('app/page.tsx');
    expect(sourceFiles(['app'], ['.tsx'])).not.toContain(
      'app/api/audit/route.ts',
    );
  });
});

describe('sourceStrings', () => {
  it('returns strings, template chunks and JSX text, never comments or import paths', () => {
    const file = scratch(
      'sample.tsx',
      [
        "import { thing } from './some-module';",
        "export { other } from './other-module';",
        "// 'a string in a comment'",
        '/* "another in a block comment" */',
        "const plain = 'plain string';",
        'const x = 1;',
        'const tpl = `a ${x} b`;',
        'const lazy = import("./lazy-module");',
        'export const el = <p title="attr text">Hello <b>there</b></p>;',
      ].join('\n'),
    );
    expect(sourceStrings(file)).toEqual([
      { text: 'plain string', line: 5, kind: 'string' },
      { text: 'a ', line: 7, kind: 'template' },
      { text: ' b', line: 7, kind: 'template' },
      { text: 'attr text', line: 9, kind: 'string' },
      { text: 'Hello ', line: 9, kind: 'jsx-text' },
      { text: 'there', line: 9, kind: 'jsx-text' },
    ]);
  });

  it('reads a repository-relative path', () => {
    expect(sourceStrings('app/_lib/metadata.ts').map((s) => s.text)).toContain(
      'Botside',
    );
  });
});

describe('jsxAttribute', () => {
  it('gives the source text of an attribute once per tag', () => {
    const file = scratch(
      'links.tsx',
      [
        'export const a = (',
        '  <div>',
        '    <Link href="/methodology">M</Link>',
        '    <Link href={reportPath(url)} prefetch={false}>R</Link>',
        '    <a href="/x">X</a>',
        '    <Link>none</Link>',
        '  </div>',
        ');',
      ].join('\n'),
    );
    expect(jsxAttribute(file, 'Link', 'href')).toEqual([
      '"/methodology"',
      'reportPath(url)',
    ]);
    expect(jsxAttribute(file, 'a', 'href')).toEqual(['"/x"']);
  });
});

describe('jsxAttributes', () => {
  it('gives each value with the line of its tag', () => {
    const file = scratch(
      'lines.tsx',
      [
        'export const a = (',
        '  <div>',
        '    <Link href="/a">A</Link>',
        '',
        '    <Link',
        '      href={reportPath(url)}',
        '    >R</Link>',
        '  </div>',
        ');',
      ].join('\n'),
    );
    expect(jsxAttributes(file, 'Link', 'href')).toEqual([
      { text: '"/a"', line: 3 },
      { text: 'reportPath(url)', line: 5 },
    ]);
  });
});

describe('lineOf', () => {
  it('counts the newlines before a match in JSX text and templates', () => {
    const file = scratch(
      'multiline.tsx',
      [
        'const t = `first',
        'second ${x} third',
        'fourth`;',
        'export const p = (',
        '  <p>',
        '    one',
        '    two',
        '  </p>',
        ');',
        "const s = 'a\\nb';",
      ].join('\n'),
    );
    const strings = sourceStrings(file);
    const head = strings.find((s) => s.text.startsWith('first'));
    const tail = strings.find((s) => s.text.includes('fourth'));
    const jsx = strings.find((s) => s.kind === 'jsx-text');
    const plain = strings.find((s) => s.kind === 'string');
    if (!head || !tail || !jsx || !plain) throw new Error('missing strings');
    expect(lineOf(head, head.text.indexOf('second'))).toBe(2);
    expect(lineOf(tail, tail.text.indexOf('fourth'))).toBe(3);
    expect(lineOf(jsx, jsx.text.indexOf('one'))).toBe(6);
    expect(lineOf(jsx, jsx.text.indexOf('two'))).toBe(7);
    // A cooked escape is not a line of the source.
    expect(lineOf(plain, plain.text.indexOf('b'))).toBe(10);
  });
});

describe('hasDirective', () => {
  it("finds a directive in the file's prologue only", () => {
    const client = scratch(
      'client.tsx',
      "'use client';\nexport const a = 1;\n",
    );
    const late = scratch('late.tsx', "export const a = 1;\n'use client';\n");
    expect(hasDirective(client, 'use client')).toBe(true);
    expect(hasDirective(client, 'use cache')).toBe(false);
    expect(hasDirective(late, 'use client')).toBe(false);
  });
});
