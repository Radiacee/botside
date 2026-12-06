import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { SOURCES } from '@/lib/data/sources';
import { S8_WORDS } from './fix-contract';
import { repoPath } from './repo';
import {
  hasDirective,
  jsxAttribute,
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
const SHADOW_CLASS = /(?<![\w-])shadow-(?!none(?![\w-]))[\w-]+/g;
const PALETTE_CLASS =
  /(?<![\w-])(?:bg|text|border|outline|ring|fill|stroke|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?![\w-])/g;

/** `file:line: what` for every string or JSX text of `files` that `problem` finds something in. */
function stringBreaks(
  files: readonly string[],
  problem: (text: string) => string | null,
): string[] {
  return files.flatMap((file) =>
    sourceStrings(file).flatMap(({ text, line }) => {
      const found = problem(text);
      return found === null ? [] : [`${file}:${line}: ${found}`];
    }),
  );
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

/** The value of each `export const <name> = …` of a file, as source text. */
function exportedConsts(file: string): Map<string, string> {
  const consts = new Map<string, string>();
  for (const statement of parse(file).statements) {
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
        consts.set(declaration.name.text, declaration.initializer.getText());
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

describe('the UI rules', () => {
  it('scans the pages and components', () => {
    expect(FILES).toContain('app/page.tsx');
    expect(FILES).toContain('lib/pages.ts');
    expect(FILES).toContain('lib/report/labels.ts');
  });

  it('S8: no string or JSX text holds a banned word', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const words = S8_WORDS.filter((word) =>
          text.toLowerCase().includes(word),
        );
        return words.length === 0 ? null : `"${words.join('", "')}"`;
      }),
    ).toEqual([]);
  });

  it('U11: no string or JSX text speaks as we, our or us', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const match = FIRST_PERSON.exec(text);
        return match === null ? null : `"${match[0]}" in "${text.trim()}"`;
      }),
    ).toEqual([]);
  });

  it('U10: absolute URLs are sources, .example placeholders or the two namespaces', () => {
    const breaks = stringBreaks(FILES, (text) => {
      const urls = (text.match(URL_IN_TEXT) ?? []).filter(urlProblem);
      return urls.length === 0 ? null : urls.join(' ');
    });
    const hireUrl = stringBreaks(FILES, (text) =>
      text.includes(AUTHOR.hireUrl) ? 'AUTHOR.hireUrl written out' : null,
    );
    expect([...breaks, ...hireUrl]).toEqual([]);
  });

  it('U9: no e-mail address outside .example, and no name of the author', () => {
    expect(
      stringBreaks(FILES, (text) => {
        const emails = [...text.matchAll(EMAIL)]
          .filter(([, domain]) => !domain.toLowerCase().endsWith('.example'))
          .map(([email]) => email);
        const name = AUTHOR_WORDS.exec(text)?.[0];
        const found = [...emails, ...(name === undefined ? [] : [name])];
        return found.length === 0 ? null : found.join(' ');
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
      ...textBreaks(UI_FILES, SHADOW_CLASS),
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
      jsxAttribute(file, 'Link', 'href')
        .filter((href) => /\/report\?|reportPath\(|reportHref\(/.test(href))
        .map((href) => `${file}: <Link href={${href}}> leads to /report`),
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
        ensureStatic === "'navigation'" || ensureStatic === '"navigation"';
      if (!isStatic && instant !== 'false') {
        found.push(
          `${file}: exports neither ensureStatic = 'navigation' nor instant = false`,
        );
      }
      if (instant !== undefined && !INSTANT_PAGES.includes(file)) {
        found.push(
          `${file}: exports instant but is not one of the three dynamic pages`,
        );
      }
      return found;
    });
    const loading = sourceFiles(['app'], ['.tsx', '.ts', '.jsx', '.js'])
      .filter((file) => /(?:^|\/)loading\.[jt]sx?$/.test(file))
      .map((file) => `${file}: a loading file puts the page behind Suspense`);
    expect([...breaks, ...loading]).toEqual([]);
  });

  it('U12: no generated PageProps or LayoutProps', () => {
    expect(textBreaks(FILES, /\b(?:PageProps|LayoutProps)</g)).toEqual([]);
  });
});
