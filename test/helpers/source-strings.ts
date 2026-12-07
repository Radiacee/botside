import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import ts from 'typescript';
import { REPO_ROOT, repoPath } from './repo';

/** A piece of text the source of a file holds, for the static UI rules. */
export interface SourceString {
  text: string;
  line: number;
  kind: 'string' | 'template' | 'jsx-text';
}

/**
 * The source files under `dirs` (folders or single files, repository-relative), as sorted
 * repository-relative paths with `/`. Test files (`*.test.*`) are left out, and a folder or
 * file that does not exist adds nothing.
 */
export function sourceFiles(
  dirs: readonly string[],
  extensions: readonly string[] = ['.ts', '.tsx'],
): string[] {
  const found = new Set<string>();
  const visit = (absolute: string): void => {
    if (!existsSync(absolute)) return;
    if (statSync(absolute).isDirectory()) {
      for (const entry of readdirSync(absolute)) {
        if (entry === 'node_modules' || entry.startsWith('.')) continue;
        visit(`${absolute}${sep}${entry}`);
      }
      return;
    }
    const name = absolute.slice(absolute.lastIndexOf(sep) + 1);
    if (name.includes('.test.')) return;
    if (!extensions.some((extension) => name.endsWith(extension))) return;
    found.add(relative(REPO_ROOT, absolute).split(sep).join('/'));
  };
  for (const dir of dirs) visit(repoPath(dir));
  return [...found].sort();
}

/**
 * The string literals, template chunks and JSX text of a file (repository-relative or
 * absolute), in source order, each with the 1-based line its text starts on (see `lineOf`
 * for a character inside it). Never comments, never import or
 * export specifiers (`import()` included), never JSX text that is only white space.
 */
export function sourceStrings(file: string): SourceString[] {
  const source = parse(file);
  const strings: SourceString[] = [];
  const add = (node: ts.Node, text: string, kind: SourceString['kind']) => {
    // JSX text starts at its first character, white space included, so that `lineOf` can
    // count its newlines; `getStart` would skip that white space.
    const start = ts.isJsxText(node) ? node.pos : node.getStart(source);
    const { line } = source.getLineAndCharacterOfPosition(start);
    strings.push({ text, line: line + 1, kind });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isModuleSpecifier(node)) {
        add(node, node.text, ts.isStringLiteral(node) ? 'string' : 'template');
      }
    } else if (
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      add(node, node.text, 'template');
    } else if (ts.isJsxText(node)) {
      if (!node.containsOnlyTriviaWhiteSpaces) add(node, node.text, 'jsx-text');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return strings;
}

/**
 * The source text of the value of `attribute` on every `<tag>` of a file that has it: a
 * quoted string with its quotes, or the expression inside `{…}`.
 */
export function jsxAttribute(
  file: string,
  tag: string,
  attribute: string,
): string[] {
  return jsxAttributes(file, tag, attribute).map((value) => value.text);
}

/** {@link jsxAttribute}, with the 1-based line each `<tag>` starts on. */
export function jsxAttributes(
  file: string,
  tag: string,
  attribute: string,
): { text: string; line: number }[] {
  const source = parse(file);
  const values: { text: string; line: number }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === tag
    ) {
      for (const property of node.attributes.properties) {
        if (
          !ts.isJsxAttribute(property) ||
          property.name.getText(source) !== attribute ||
          property.initializer === undefined
        ) {
          continue;
        }
        const value = property.initializer;
        const { line } = source.getLineAndCharacterOfPosition(
          node.getStart(source),
        );
        values.push({
          text:
            ts.isJsxExpression(value) && value.expression !== undefined
              ? value.expression.getText(source)
              : value.getText(source),
          line: line + 1,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return values;
}

/**
 * The 1-based source line of the character at `index` of a string's text. JSX text and
 * template chunks hold their newlines as written, so each one before `index` is a line; in
 * a string literal a newline comes from an escape, so the literal's own line is the answer.
 * Known limit: `text` is the cooked text (SourceString, a frozen contract, keeps no raw
 * form), so in a template chunk an escaped `\n` before `index` also counts as a line, and
 * the line named can be later than the one written.
 */
export function lineOf(string: SourceString, index: number): number {
  if (string.kind === 'string') return string.line;
  return string.line + (string.text.slice(0, index).match(/\n/g) ?? []).length;
}

/** The module specifiers a file imports or re-exports, with their lines. */
export function importsOf(file: string): { from: string; line: number }[] {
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

/** Whether the file's prologue holds the directive, such as `'use client'`. */
export function hasDirective(file: string, directive: string): boolean {
  for (const statement of parse(file).statements) {
    if (
      !ts.isExpressionStatement(statement) ||
      !ts.isStringLiteral(statement.expression)
    ) {
      return false;
    }
    if (statement.expression.text === directive) return true;
  }
  return false;
}

function parse(file: string): ts.SourceFile {
  const absolute = isAbsolute(file) ? file : repoPath(file);
  return ts.createSourceFile(
    absolute,
    readFileSync(absolute, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    absolute.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

// `import … from 'x'`, `export … from 'x'`, `import('x')`, `import x = require('x')` and `import('x')` types.
function isModuleSpecifier(node: ts.Node): boolean {
  const parent = node.parent;
  return (
    ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
      parent.moduleSpecifier === node) ||
    ts.isExternalModuleReference(parent) ||
    (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) ||
    (ts.isCallExpression(parent) &&
      parent.expression.kind === ts.SyntaxKind.ImportKeyword)
  );
}
