import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, it } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { SOURCES } from '@/lib/data/sources';
import { S8_WORDS } from './fix-contract';
import { repoPath } from './repo';
import {
  hasDirective,
  jsxAttributes,
  lineOf,
  sourceFiles,
  sourceStrings,
} from './source-strings';

/*
 * The static guard of the Milestone 3 Global Constraints: each rule reads the source of the
 * pages, the components and the files that hold their copy, and names the file and line of
 * every break.
 */

const UI_DIRS = ['app', 'components'];
const COPY_FILES = [
  'lib/pages.ts',
  'lib/report/labels.ts',
  'lib/data/policy-facts.ts',
  'lib/data/check-docs.ts',
];
const FILES = sourceFiles([...UI_DIRS, ...COPY_FILES]);
const UI_FILES = FILES.filter((file) =>
  UI_DIRS.some((dir) => file.startsWith(`${dir}/`)),
);

const CLIENT_FILES = [
  'app/error.tsx',
  'components/ui/copy-button.tsx',
  'components/ui/print-button.tsx',
];
const CLIENT_IMPORTS = ['react', 'next/link'];
const HTML_DOOR = 'components/ui/code-block.tsx';
const INSTANT_PAGES = [
  'app/report/page.tsx',
  'app/tools/ai-robots-txt/page.tsx',
  'app/tools/product-json-ld/page.tsx',
];
const COLOUR_EXEMPT = (file: string) =>
  file === 'app/opengraph-image.tsx' || file.startsWith('components/og/');

const SOURCE_URLS = new Set(Object.values(SOURCES).map((source) => source.url));
const OTHER_URLS = new Set([
  'http://www.w3.org/2000/svg',
  'https://schema.org',
]);

const FIRST_PERSON =
  /(?<![\p{L}\p{N}_'-])(?:we're|we've|we'll|ours|our|Our|we|We|us)(?![\p{L}\p{N}_])/u;
const URL_IN_TEXT = /https?:\/\/[^\s'"`<>()]+/g;
const EMAIL = /[\w.%+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const AUTHOR_WORDS = /\bDaev\b|daveloper/i;

const HEX_COLOUR =
  /(?<![\w&#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})(?![\w-])/gi;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?)\(/g;
const EFFECTS = /gradient|backdrop-blur|drop-shadow/g;
// Every shadow utility but `shadow-none`: `shadow`, `shadow-sm`, `shadow-[…]`, `shadow-(--x)`,
// `inset-shadow-*` and `text-shadow-*`. Bare `shadow` is a word of prose too, so it is read
// from className strings only (SHADOW_CLASS); the hyphenated forms are read from every string
// literal and template chunk (SHADOW_UTILITY), wherever a class string is kept: a constant, a
// variant map, a helper's return value or another prop.
const SHADOW_CLASS =
  /(?<![\w-])(?:inset-|text-)?shadow(?:-(?!none(?![\w-]))[\w[\]().,%/-]+)?(?![\w-])/g;
const SHADOW_UTILITY =
  /(?<![\w-])(?:inset-|text-)?shadow-(?!none(?![\w-]))[\w[\]().,%/-]+(?![\w-])/g;
// The palettes of Tailwind's default theme, as the installed version defines them.
const PALETTES = [
  ...readFileSync(
    repoPath('node_modules/tailwindcss/theme.css'),
    'utf8',
  ).matchAll(/--color-([a-z]+)-50:/g),
].map((match) => match[1]);
const PALETTE_CLASS = new RegExp(
  String.raw`(?<![\w-])(?:bg|text|border|outline|ring|fill|stroke|decoration)-(?:${PALETTES.join('|')})-\d{2,3}(?![\w-])`,
  'g',
);

/** What a rule found in a text, and where in the text it starts. */
type Found = { what: string; index: number } | null;

/**
 * `file:line: what` for every string or JSX text of `files` that `problem` finds something
 * in; the line is the one the find starts on.
 */
function stringBreaks(
  files: readonly string[],
  problem: (text: string) => Found,
): string[] {
  return files.flatMap((file) =>
    sourceStrings(file).flatMap((string) => {
      const found = problem(string.text);
      return found === null
        ? []
        : [`${file}:${lineOf(string, found.index)}: ${found.what}`];
    }),
  );
}

/** A string literal or template chunk: its text, its source as written and its line. */
interface Literal {
  text: string;
  raw: string;
  line: number;
}

/** The string literals and template chunks under `root`, in source order. */
function literalsUnder(source: ts.SourceFile, root: ts.Node): Literal[] {
  const found: Literal[] = [];
  const collect = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      );
      found.push({
        text: node.text,
        raw: node.getText(source),
        line: line + 1,
      });
    }
    ts.forEachChild(node, collect);
  };
  collect(root);
  return found;
}

/** Every string literal and template chunk of a file. */
function literals(file: string): Literal[] {
  const source = parse(file);
  return literalsUnder(source, source);
}

/** The class strings of a file: the literals inside its `className` attributes. */
function classStrings(file: string): Literal[] {
  const source = parse(file);
  const found: Literal[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(source) === 'className' &&
      node.initializer !== undefined
    ) {
      found.push(...literalsUnder(source, node.initializer));
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * `file:line: match` for every match of `pattern` in `strings`. The line counts the newlines
 * written in the source before the match, so an escaped `\n` is not a line. Each match is
 * found in the raw source after the one before it, so a class that appears more than once
 * is named at each of its lines.
 */
function literalBreaks(
  file: string,
  strings: readonly Literal[],
  pattern: RegExp,
): string[] {
  return strings.flatMap(({ text, raw, line }) => {
    let from = 0;
    return [...text.matchAll(pattern)].map((match) => {
      const found = raw.indexOf(match[0], from);
      const at = found === -1 ? from : found;
      from = at + (found === -1 ? 0 : match[0].length);
      const newlines = (raw.slice(0, at).match(/\n/g) ?? []).length;
      return `${file}:${line + newlines}: ${match[0]}`;
    });
  });
}

/**
 * The shadow utilities of `files`: a hyphenated one in any string literal or template chunk,
 * and a bare `shadow` in a className string.
 */
function shadowBreaks(files: readonly string[]): string[] {
  return files.flatMap((file) => [
    ...literalBreaks(file, literals(file), SHADOW_UTILITY),
    ...literalBreaks(
      file,
      classStrings(file),
      /(?<![\w-])(?:inset-|text-)?shadow(?![\w-])/g,
    ),
  ]);
}

/** `file:line: what` for every match of `pattern` in the text of `files`. */
function textBreaks(files: readonly string[], pattern: RegExp): string[] {
  return files.flatMap((file) => {
    const text = readFileSync(repoPath(file), 'utf8');
    return [...text.matchAll(pattern)].map(
      (match) => `${file}:${lineAt(text, match.index)}: ${match[0]}`,
    );
  });
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function parse(file: string): ts.SourceFile {
  const path = repoPath(file);
  return ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

/** The module specifiers a file imports or re-exports, with their lines. */
function importsOf(file: string): { from: string; line: number }[] {
  const source = parse(file);
  const found: { from: string; line: number }[] = [];
  const visit = (node: ts.Node): void => {
    let specifier: ts.Expression | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier;
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      specifier = node.arguments[0];
    }
    if (specifier !== undefined && ts.isStringLiteral(specifier)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push({ from: specifier.text, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The value of each `export const <name> = …` of a file, as source text, with its line. */
function exportedConsts(
  file: string,
): Map<string, { text: string; line: number }> {
  const source = parse(file);
  const consts = new Map<string, { text: string; line: number }>();
  for (const statement of source.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    ) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) {
        const { line } = source.getLineAndCharacterOfPosition(
          statement.getStart(),
        );
        consts.set(declaration.name.text, {
          text: declaration.initializer.getText(),
          line: line + 1,
        });
      }
    }
  }
  return consts;
}

function urlProblem(url: string): boolean {
  const trimmed = url.replace(/[.,;:!?]+$/, '');
  if (SOURCE_URLS.has(trimmed) || OTHER_URLS.has(trimmed)) return false;
  const host = URL.parse(trimmed)?.hostname ?? '';
  return !(host === 'example' || host.endsWith('.example'));
}

/** The palette and shadow utilities in a class string. */
function classProblems(classes: string): string[] {
  return [
    ...classes.matchAll(PALETTE_CLASS),
    ...classes.matchAll(SHADOW_CLASS),
  ].map((match) => match[0]);
}

describe('the U6 patterns', () => {
  it("know every palette of Tailwind's default theme", () => {
    expect(PALETTES).toContain('olive');
    expect(PALETTES).toContain('gray');
  });

  it.each([
    'bg-olive-500',
    'text-taupe-900',
    'fill-mist-50',
    'hover:border-mauve-200',
    'shadow',
    'shadow-[0_1px_var(--x)]',
    'shadow-(--s)',
    'inset-shadow-sm',
    'text-shadow-lg',
  ])('catch %s', (probe) => {
    // A variant prefix such as `hover:` is not part of the match.
    expect(classProblems(`p-2 ${probe} text-ink`)).toEqual([
      probe.replace(/^.*:/, ''),
    ]);
  });

  it('allow shadow-none and the theme colours', () => {
    expect(classProblems('shadow-none bg-paper text-ink border-rule')).toEqual(
      [],
    );
  });
});

describe('the U6 shadow scan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'botside-ui-rules-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  /** The shadow breaks of a scratch file holding `source`. */
  function shadowsIn(name: string, source: string): string[] {
    const file = join(dir, name);
    writeFileSync(file, source);
    return shadowBreaks([file]).map((line) => line.slice(file.length + 1));
  }

  it('catches a shadow class held in a constant', () => {
    expect(
      shadowsIn(
        'constant.tsx',
        "const CARD = 'p-4 shadow-sm';\nexport const C = () => <div className={CARD} />;\n",
      ),
    ).toEqual(['1: shadow-sm']);
  });

  it('catches a shadow class in a variant map', () => {
    expect(
      shadowsIn(
        'variants.tsx',
        "const VARIANTS = {\n  primary: 'bg-ink shadow-md',\n  quiet: 'bg-paper',\n};\n",
      ),
    ).toEqual(['2: shadow-md']);
  });

  it("catches a shadow class in a helper's return value", () => {
    expect(
      shadowsIn(
        'helper.tsx',
        'export function classes(x: string) {\n  return `p-2 ${x} inset-shadow-sm`;\n}\n',
      ),
    ).toEqual(['2: inset-shadow-sm']);
  });

  it('catches a shadow class passed through another prop', () => {
    expect(
      shadowsIn(
        'prop.tsx',
        'export const C = () => <Card tone="text-shadow-lg" />;\n',
      ),
    ).toEqual(['1: text-shadow-lg']);
  });

  it('catches a bare shadow in a className', () => {
    expect(
      shadowsIn(
        'bare.tsx',
        'export const C = () => (\n  <div\n    className="p-2 shadow"\n  />\n);\n',
      ),
    ).toEqual(['3: shadow']);
  });

  it('names the line of every occurrence of a class that appears more than once', () => {
    expect(
      shadowsIn(
        'repeated.tsx',
        'const A = `p-2 shadow-sm\n  m-1\n  shadow-sm`;\nconst B = `shadow-sm\nx shadow-sm`;\n',
      ),
    ).toEqual(['1: shadow-sm', '3: shadow-sm', '4: shadow-sm', '5: shadow-sm']);
  });

  it('counts lines in the source, not in escaped newlines', () => {
    expect(
      shadowsIn('escaped.tsx', 'const A = `one\\ntwo shadow-lg`;\n'),
    ).toEqual(['1: shadow-lg']);
  });

  it('leaves prose, labels and shadow-none alone', () => {
    expect(
      shadowsIn(
        'clean.tsx',
        [
          "const FLAT = 'p-4 shadow-none';",
          'export const C = () => (',
          '  <div aria-label="No shadow here" className={FLAT}>',
          '    A shadow falls on the page, with no drop-shadow class.',
          '  </div>',
          ');',
          '',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

describe('the UI rules', () => {
  it('scans the pages and components', () => {
    expect(FILES).toContain('app/page.tsx');
    expect(FILES).toContain('lib/pages.ts');
    expect(FILES).toContain('lib/report/labels.ts');
  });

  it('S8: no string or JSX text holds a banned word', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const lower = text.toLowerCase();
        const words = S8_WORDS.filter((word) => lower.includes(word));
        return words.length === 0
          ? null
          : { what: `"${words.join('", "')}"`, index: lower.indexOf(words[0]) };
      }),
    ).toEqual([]);
  });

  it('U11: no string or JSX text speaks as we, our or us', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const match = FIRST_PERSON.exec(text);
        return match === null
          ? null
          : { what: `"${match[0]}" in "${text.trim()}"`, index: match.index };
      }),
    ).toEqual([]);
  });

  it('U10: absolute URLs are sources, .example placeholders or the two namespaces', () => {
    const breaks = stringBreaks(FILES, (text) => {
      const urls = [...text.matchAll(URL_IN_TEXT)].filter((match) =>
        urlProblem(match[0]),
      );
      return urls.length === 0
        ? null
        : {
            what: urls.map((match) => match[0]).join(' '),
            index: urls[0].index,
          };
    });
    const hireUrl = stringBreaks(FILES, (text) =>
      text.includes(AUTHOR.hireUrl)
        ? {
            what: 'AUTHOR.hireUrl written out',
            index: text.indexOf(AUTHOR.hireUrl),
          }
        : null,
    );
    expect([...breaks, ...hireUrl]).toEqual([]);
  });

  it('U9: no e-mail address outside .example, and no name of the author', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const emails = [...text.matchAll(EMAIL)].filter(
          ([, domain]) => !domain.toLowerCase().endsWith('.example'),
        );
        const name = AUTHOR_WORDS.exec(text);
        const found = [...emails, ...(name === null ? [] : [name])].sort(
          (a, b) => a.index - b.index,
        );
        return found.length === 0
          ? null
          : {
              what: found.map((match) => match[0]).join(' '),
              index: found[0].index,
            };
      }),
    ).toEqual([]);
  });

  it('U6: components and pages use colour tokens only, with no effects', () => {
    const coloured = UI_FILES.filter((file) => !COLOUR_EXEMPT(file));
    expect([
      ...textBreaks(coloured, HEX_COLOUR),
      ...textBreaks(coloured, COLOUR_FUNCTION),
      ...textBreaks(coloured, PALETTE_CLASS),
      ...textBreaks(UI_FILES, EFFECTS),
      ...shadowBreaks(UI_FILES),
    ]).toEqual([]);
  });

  it("U3: only the three client files say 'use client', and they import from react and next/link only", () => {
    const clients = FILES.filter((file) => hasDirective(file, 'use client'));
    const extra = clients
      .filter((file) => !CLIENT_FILES.includes(file))
      .map((file) => `${file}:1: 'use client' in a file that may not have it`);
    const imports = clients
      .filter((file) => CLIENT_FILES.includes(file))
      .flatMap((file) =>
        importsOf(file)
          .filter(({ from }) => !CLIENT_IMPORTS.includes(from))
          .map(({ from, line }) => `${file}:${line}: imports ${from}`),
      );
    expect([...extra, ...imports]).toEqual([]);
  });

  it('U2: dangerouslySetInnerHTML appears only in the code block', () => {
    expect(
      textBreaks(
        FILES.filter((file) => file !== HTML_DOOR),
        /dangerouslySetInnerHTML/g,
      ),
    ).toEqual([]);
  });

  it('U1: no next/form, and no next/link into /report?', () => {
    const forms = FILES.flatMap((file) =>
      importsOf(file)
        .filter(({ from }) => from === 'next/form')
        .map(({ line }) => `${file}:${line}: imports next/form`),
    );
    const links = FILES.flatMap((file) =>
      jsxAttributes(file, 'Link', 'href')
        .filter(({ text }) => /\/report\?|reportPath\(|reportHref\(/.test(text))
        .map(
          ({ text, line }) =>
            `${file}:${line}: <Link href={${text}}> leads to /report`,
        ),
    );
    expect([...forms, ...links]).toEqual([]);
  });

  it('U4: every page is static or a blocking dynamic page, and no loading.tsx exists', () => {
    const pages = FILES.filter(
      (file) => file.startsWith('app/') && /(?:^|\/)page\.tsx$/.test(file),
    );
    expect(pages.length).toBeGreaterThan(0);
    const breaks = pages.flatMap((file) => {
      const consts = exportedConsts(file);
      const found: string[] = [];
      const ensureStatic = consts.get('ensureStatic');
      const instant = consts.get('instant');
      const isStatic =
        ensureStatic?.text === "'navigation'" ||
        ensureStatic?.text === '"navigation"';
      if (!isStatic && instant?.text !== 'false') {
        const line = ensureStatic?.line ?? instant?.line ?? 1;
        found.push(
          `${file}:${line}: exports neither ensureStatic = 'navigation' nor instant = false`,
        );
      }
      if (instant !== undefined && !INSTANT_PAGES.includes(file)) {
        found.push(
          `${file}:${instant.line}: exports instant but is not one of the three dynamic pages`,
        );
      }
      return found;
    });
    const loading = sourceFiles(['app'], ['.tsx', '.ts', '.jsx', '.js'])
      .filter((file) => /(?:^|\/)loading\.[jt]sx?$/.test(file))
      .map((file) => `${file}:1: a loading file puts the page behind Suspense`);
    expect([...breaks, ...loading]).toEqual([]);
  });

  it('U12: no generated PageProps or LayoutProps', () => {
    expect(textBreaks(FILES, /\b(?:PageProps|LayoutProps)</g)).toEqual([]);
  });
});
