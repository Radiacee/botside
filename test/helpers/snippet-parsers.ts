import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  LiquidHTMLASTParsingError,
  NodeTypes,
  TAGS_WITHOUT_MARKUP,
  toLiquidHtmlAST,
  walk,
  type LiquidHtmlNode,
  type LiquidString,
} from '@shopify/liquid-html-parser';
import { load } from 'cheerio';
import { Engine } from 'php-parser';
import robotsParser from 'robots-parser';
import ts from 'typescript';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { PLACEHOLDER_ORIGIN } from '@/lib/fixes/escape';
import {
  isElement,
  ownText,
  type DomElement,
  type DomNode,
  type DomRoot,
} from '@/lib/parse/dom';
import { textFileFromFetch } from '@/lib/parse/llms';
import { isAllowed, parseRobots } from '@/lib/parse/robots';
import type { RobotsFile, Snippet } from '@/lib/types';
import { okFetch } from './snapshot';

/*
 * One assertion per language a fix writes. Each throws an Error whose message
 * starts with the language, names the problem and quotes the place:
 * `Liquid: output whose markup does not parse at "{{ 7*7 }}"`.
 */

export interface LiquidUsage {
  lookups: string[];
  filters: string[];
  tags: string[];
  assigned: string[];
}

export interface PhpUsage {
  functions: string[];
  methods: string[];
  hooks: string[];
}

export interface HtmlFacts {
  jsonLd: unknown[];
  meta: Record<string, string>;
  title: string | null;
}

export interface InstructionFacts {
  steps: number;
  blocks: { lang: string; code: string }[];
}

const REPO = fileURLToPath(new URL('../..', import.meta.url));

/** Parses a Liquid template strictly (V1, V2) and returns what it uses. */
export function assertLiquid(source: string): LiquidUsage {
  let document: LiquidHtmlNode;
  try {
    document = toLiquidHtmlAST(source, {
      mode: 'strict',
      allowUnclosedDocumentNode: false,
    });
  } catch (error) {
    if (!(error instanceof LiquidHTMLASTParsingError)) throw error;
    const line = error.loc?.start.line ?? 1;
    throw problem(
      'Liquid',
      `${error.message} on line ${line}`,
      lineOf(source, line),
    );
  }
  const found: Record<keyof LiquidUsage, Found[]> = {
    lookups: [],
    filters: [],
    tags: [],
    assigned: [],
  };
  walk(document, (node, parent) => {
    const place = node.source.slice(node.position.start, node.position.end);
    const at = node.position.start;
    switch (node.type) {
      case NodeTypes.LiquidErrorNode:
        throw problem('Liquid', 'a part the parser could not read', place);
      case NodeTypes.LiquidVariableOutput:
        if (typeof node.markup === 'string') {
          throw problem('Liquid', 'output whose markup does not parse', place);
        }
        break;
      case NodeTypes.LiquidTag:
      case NodeTypes.LiquidRawTag:
        if (node.name === 'raw') throw problem('Liquid', 'a raw tag', place);
        if (
          typeof node.markup === 'string' &&
          !(node.markup === '' && TAGS_WITHOUT_MARKUP.includes(node.name))
        ) {
          throw problem(
            'Liquid',
            `tag "${node.name}" whose markup does not parse`,
            place,
          );
        }
        found.tags.push({ value: node.name, at });
        break;
      case NodeTypes.LiquidBranch:
        if (
          typeof node.markup === 'string' &&
          !(node.markup === '' && (node.name === null || node.name === 'else'))
        ) {
          throw problem(
            'Liquid',
            `branch "${node.name}" whose markup does not parse`,
            place,
          );
        }
        if (node.name !== null) found.tags.push({ value: node.name, at });
        break;
      case NodeTypes.VariableLookup: {
        const names = [
          node.name,
          ...node.lookups.filter(isString).map((key) => key.value),
        ];
        const value = names.filter((name) => name !== null).join('.');
        const captured =
          parent?.type === NodeTypes.LiquidTag &&
          parent.name === 'capture' &&
          parent.markup === node;
        if (value !== '')
          found[captured ? 'assigned' : 'lookups'].push({ value, at });
        break;
      }
      case NodeTypes.LiquidFilter:
        found.filters.push({ value: node.name, at });
        break;
      case NodeTypes.AssignMarkup:
        found.assigned.push({ value: node.name, at });
        break;
      case NodeTypes.ForMarkup:
        found.assigned.push({ value: node.variableName, at });
        break;
    }
  });
  return {
    lookups: inOrder(found.lookups),
    filters: inOrder(found.filters),
    tags: inOrder(found.tags),
    assigned: inOrder(found.assigned),
  };
}

// The parts of php-parser's nodes that assertPhp reads.
interface PhpNode {
  kind: string;
  loc?: { source: string | null; start: { line: number } } | null;
  raw?: string;
  type?: string;
  name?: unknown;
  value?: unknown;
  what?: PhpNode;
  offset?: PhpNode;
  arguments?: PhpNode[];
}

const PHP_OPEN = '<?php\n';
const PHP_FORBIDDEN: Readonly<Record<string, string>> = {
  inline: 'HTML outside the PHP code',
  eval: 'eval',
  include: 'include or require',
};
const PHP_HOOKS = ['add_filter', 'add_action'];
const PHP_TIMEOUT_MS = 10_000;
const linted = new Set<string>();

/** Parses a PHP file (V3), lints it with `php -l` where PHP exists (V9), and returns what it calls. */
export function assertPhp(source: string): PhpUsage {
  if (!source.startsWith(PHP_OPEN)) {
    throw problem(
      'PHP',
      'the source does not start with "<?php" and a newline',
      firstLine(source),
    );
  }
  const close = source.indexOf('?>');
  if (close !== -1)
    throw problem('PHP', 'a closing "?>" tag', lineAt(source, close));
  let program: unknown;
  try {
    program = new Engine({
      parser: { suppressErrors: false },
      ast: { withPositions: true, withSource: true },
    }).parseCode(source, 'snippet.php');
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const line =
      (error as SyntaxError & { lineNumber?: number }).lineNumber ?? 1;
    throw problem('PHP', error.message, lineOf(source, line));
  }
  const usage: PhpUsage = { functions: [], methods: [], hooks: [] };
  visitPhp(program, (node, parent) => {
    const forbidden = PHP_FORBIDDEN[node.kind];
    if (forbidden !== undefined)
      throw problem('PHP', forbidden, phpSource(node));
    if (node.kind === 'encapsed' && node.type === 'shell') {
      throw problem('PHP', 'a shell command', phpSource(node));
    }
    // The literal parts of an interpolated string or a heredoc have no quotes of their own.
    if (node.kind === 'string' && parent?.kind !== 'encapsedpart') {
      const raw = node.raw ?? '';
      if (raw.length < 2 || !`'"`.includes(raw[0]) || raw.at(-1) !== raw[0]) {
        throw problem('PHP', 'a string without its closing quote', raw);
      }
    }
    if (node.kind === 'call' && node.what !== undefined)
      collectCall(node, usage);
  });
  lintPhp(source);
  return {
    functions: [...new Set(usage.functions)],
    methods: [...new Set(usage.methods)],
    hooks: [...new Set(usage.hooks)],
  };
}

/** Transpiles TSX (V4) and throws on its first diagnostic. */
export function assertTsx(source: string): void {
  const { diagnostics = [] } = ts.transpileModule(source, {
    fileName: 'snippet.tsx',
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve },
  });
  if (diagnostics.length > 0) throw diagnosticProblem('TSX', diagnostics[0]);
}

const NEXT_OPTIONS: ts.CompilerOptions = {
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  skipLibCheck: true,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  types: [],
};
// Library files parsed once per test run: a type-check then takes about 0.1 s.
const libraryFiles = new Map<string, ts.SourceFile>();

/**
 * Type-checks `source` as the file `filename` of a Next.js app against the
 * installed `next` (V4). The file is served from memory, never written.
 */
export function assertNextTypes(source: string, filename: string): void {
  const virtual = path.join(REPO, '.snippet-check', filename);
  const host = ts.createCompilerHost(NEXT_OPTIONS, true);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (fileName === virtual) {
      return ts.createSourceFile(fileName, source, languageVersion, true);
    }
    let file = libraryFiles.get(fileName);
    if (file === undefined) {
      file = getSourceFile.call(
        host,
        fileName,
        languageVersion,
        onError,
        shouldCreate,
      );
      if (file !== undefined) libraryFiles.set(fileName, file);
    }
    return file;
  };
  host.fileExists = (fileName) =>
    fileName === virtual || fileExists.call(host, fileName);
  host.readFile = (fileName) =>
    fileName === virtual ? source : readFile.call(host, fileName);
  const program = ts.createProgram([virtual], NEXT_OPTIONS, host);
  const diagnostics = ts.getPreEmitDiagnostics(
    program,
    program.getSourceFile(virtual),
  );
  if (diagnostics.length > 0)
    throw diagnosticProblem('TypeScript', diagnostics[0]);
}

const runtimeRequire = createRequire(import.meta.url);

/**
 * The exports of a TypeScript module, run in a fresh `node:vm` context. Only
 * ever given text that Botside generated. Values come from another realm, so
 * compare them with `toEqual`, not `toStrictEqual` or `instanceof`.
 */
export function evaluateTs(source: string): Record<string, unknown> {
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName: 'snippet.tsx',
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  });
  if (diagnostics.length > 0) throw diagnosticProblem('TSX', diagnostics[0]);
  const commonJs = { exports: {} as Record<string, unknown> };
  vm.runInNewContext(
    outputText,
    {
      module: commonJs,
      exports: commonJs.exports,
      require: runtimeRequire,
      URL,
      Response,
      JSON,
    },
    { filename: 'snippet.js' },
  );
  return commonJs.exports;
}

export function assertJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch (error) {
    const message = (error as Error).message;
    const position = /position (\d+)/.exec(message);
    throw problem(
      'JSON',
      message,
      position ? lineAt(source, Number(position[1])) : firstLine(source),
    );
  }
}

const HTML_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'meta',
  'title',
  'link',
]);

/**
 * Reads an HTML fragment of head elements: only script (JSON-LD), meta, title
 * and link elements and comments, no event handler, no text between elements.
 */
export function assertHtml(source: string): HtmlFacts {
  const root = load(source, null, false).root()[0] as unknown as DomRoot;
  const facts: HtmlFacts = { jsonLd: [], meta: {}, title: null };
  readHtml(root.children, true, facts);
  return facts;
}

const ROBOTS_LINE =
  /^(User-agent|Allow|Disallow|Sitemap|Content-Signal):( \S.*)?$/;
const ROBOTS_AGENTS = ['*', 'Googlebot', ...AI_BOTS.map((bot) => bot.token)];
const ROBOTS_PATHS = ['/', '/some/page'];

/**
 * Reads a robots.txt that Botside's parser and robots-parser agree on for `*`,
 * Googlebot and every AI crawler, and returns what `parseRobots` finds.
 */
export function assertRobotsTxt(source: string): RobotsFile {
  const lines = source.split('\n');
  const withCr = lines.find((line) => line.includes('\r'));
  if (withCr !== undefined)
    throw problem('robots.txt', 'a carriage return', withCr);
  for (const line of lines) {
    if (line !== '' && !line.startsWith('#') && !ROBOTS_LINE.test(line)) {
      throw problem('robots.txt', 'a line that is not a robots.txt rule', line);
    }
  }
  const file = parseRobots(source);
  if (file.groups.length === 0) {
    throw problem('robots.txt', 'no User-agent group', firstLine(source));
  }
  for (const group of file.groups) {
    const signals = Object.keys(group.contentSignals).length;
    if (
      group.userAgents.length === 0 ||
      (group.rules.length === 0 && signals === 0)
    ) {
      throw problem(
        'robots.txt',
        'a group without a user agent, or without a rule or signal',
        `User-agent: ${group.userAgents.join(' ')}`,
      );
    }
  }
  const reference = robotsParser(`${PLACEHOLDER_ORIGIN}/robots.txt`, source);
  for (const agent of ROBOTS_AGENTS) {
    for (const pathname of ROBOTS_PATHS) {
      const botside = isAllowed(file, agent, pathname).allowed;
      const other =
        reference.isAllowed(`${PLACEHOLDER_ORIGIN}${pathname}`, agent) !==
        false;
      if (botside !== other) {
        const place =
          lines.find((line) =>
            line.toLowerCase().includes(agent.toLowerCase()),
          ) ?? firstLine(source);
        throw problem(
          'robots.txt',
          `Botside ${botside ? 'allows' : 'disallows'} ${pathname} for ${agent} and robots-parser does not`,
          place,
        );
      }
    }
  }
  return file;
}

const FENCE_LANGS: ReadonlySet<string> = new Set([
  'txt',
  'liquid',
  'html',
  'php',
  'tsx',
  'json',
]);
const FENCE = /^(`{3,})(.*)$/;
const STEP = /^(\d+)\. \S/;
const CONTINUATION = /^ {3}\S/;
const CODE_SPAN = /(`+)(?!`)(.*?[^`])\1(?!`)/g;

/**
 * Reads instructions: 2 to 7 numbered steps, continuation lines indented by
 * three spaces, fenced blocks whose code passes the parser for their language,
 * and no `<` outside a code span.
 */
export function assertInstructions(source: string): InstructionFacts {
  const lines = source.split('\n');
  const blocks: InstructionFacts['blocks'] = [];
  let steps = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = FENCE.exec(line);
    if (fence !== null) {
      const [, ticks, lang] = fence;
      if (!FENCE_LANGS.has(lang))
        throw problem('Instructions', `a fence for "${lang}"`, line);
      const end = lines.findIndex(
        (candidate, at) =>
          at > index &&
          /^`+$/.test(candidate) &&
          candidate.length >= ticks.length,
      );
      if (end === -1)
        throw problem('Instructions', 'a fence that is never closed', line);
      const code = `${lines.slice(index + 1, end).join('\n')}\n`;
      try {
        assertCode(lang, code);
      } catch (error) {
        throw new Error(
          `Instructions: in the ${lang} block: ${(error as Error).message}`,
          {
            cause: error,
          },
        );
      }
      blocks.push({ lang, code });
      index = end;
      continue;
    }
    if (line.trim() === '') continue;
    const step = STEP.exec(line);
    if (step !== null) {
      steps += 1;
      if (Number(step[1]) !== steps) {
        throw problem(
          'Instructions',
          `step ${steps} is numbered ${step[1]}`,
          line,
        );
      }
    } else if (steps === 0 || !CONTINUATION.test(line)) {
      throw problem(
        'Instructions',
        'a line that is not a step, a continuation or blank',
        line,
      );
    }
    if (line.replace(CODE_SPAN, '').includes('<')) {
      throw problem('Instructions', 'raw HTML outside a code span', line);
    }
  }
  if (steps < 2 || steps > 7) {
    throw problem(
      'Instructions',
      `${steps} steps instead of 2 to 7`,
      firstLine(source),
    );
  }
  return { steps, blocks };
}

/** Sends a snippet to the parser for its kind and language. */
export function assertSnippet(snippet: Snippet): void {
  if (snippet.kind === 'code') {
    assertCode(snippet.lang, snippet.code);
    return;
  }
  if (snippet.lang !== 'md') {
    throw problem(
      'Instructions',
      `the language "${snippet.lang}" instead of "md"`,
      firstLine(snippet.code),
    );
  }
  if (snippet.filename !== undefined) {
    throw problem('Instructions', 'a file name', snippet.filename);
  }
  assertInstructions(snippet.code);
}

let phpOnPath: boolean | undefined;
const PHP_PRELUDE =
  '<?php\nfunction add_filter() {}\nfunction add_action() {}\n?>';

/**
 * What `echo <expression>;` prints after `snippet` runs (V9), with
 * `add_filter` and `add_action` defined as functions that do nothing; null
 * without a php binary. An error, a warning or a notice throws.
 */
export function runPhp(snippet: string, expression: string): string | null {
  if (!hasPhp()) return null;
  const result = spawnSync(
    'php',
    [
      '-n',
      '-d',
      'display_errors=stderr',
      '-d',
      'log_errors=0',
      '-d',
      'error_reporting=-1',
    ],
    {
      input: `${PHP_PRELUDE}${snippet}\necho ${expression};\n`,
      encoding: 'utf8',
      timeout: PHP_TIMEOUT_MS,
    },
  );
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0 || result.stderr !== '') {
    throw new Error(`PHP: exit ${result.status}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

interface Found {
  value: string;
  at: number;
}

function assertCode(lang: string, code: string): void {
  switch (lang) {
    case 'liquid':
      assertLiquid(code);
      return;
    case 'php':
      assertPhp(code);
      return;
    case 'tsx':
      assertTsx(code);
      return;
    case 'json':
      assertJson(code);
      return;
    case 'html':
      assertHtml(code);
      return;
    case 'txt':
      if (/^User-agent:/m.test(code)) assertRobotsTxt(code);
      return;
    case 'md': {
      const llms = textFileFromFetch(
        okFetch(`${PLACEHOLDER_ORIGIN}/llms.txt`, code),
      );
      if (llms.state !== 'present' || !llms.hasTitle) {
        throw problem(
          'Markdown',
          'not an llms.txt that starts with a "# " title',
          firstLine(code),
        );
      }
      return;
    }
    default:
      throw new Error(`Snippet: no parser for the language "${lang}"`);
  }
}

function readHtml(nodes: DomNode[], outside: boolean, facts: HtmlFacts): void {
  for (const node of nodes) {
    if (node.type === 'comment') continue;
    if (node.type === 'text') {
      if (outside && node.data.trim() !== '') {
        throw problem('HTML', 'text outside an element', node.data.trim());
      }
      continue;
    }
    if (!isElement(node))
      throw problem('HTML', `a ${node.type} node`, node.type);
    const tag = openingTag(node);
    if (!HTML_ELEMENTS.has(node.name)) {
      throw problem(
        'HTML',
        `a ${node.name} element, which a fix may not write`,
        tag,
      );
    }
    if (
      Object.keys(node.attribs).some((name) =>
        name.toLowerCase().startsWith('on'),
      )
    ) {
      throw problem('HTML', 'an event handler attribute', tag);
    }
    if (node.name === 'script') facts.jsonLd.push(scriptJson(node, tag));
    const key = node.attribs.name ?? node.attribs.property;
    const content = node.attribs.content;
    if (node.name === 'meta' && key !== undefined && content !== undefined) {
      facts.meta[key] ??= content;
    }
    if (node.name === 'title') facts.title ??= ownText(node);
    readHtml(node.children, false, facts);
  }
}

function scriptJson(script: DomElement, tag: string): unknown {
  if (script.attribs.type !== 'application/ld+json') {
    throw problem('HTML', 'a script that is not JSON-LD', tag);
  }
  const text = ownText(script);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw problem(
      'HTML',
      `JSON-LD that does not parse (${(error as Error).message})`,
      text.trim(),
    );
  }
}

function openingTag(element: DomElement): string {
  const attributes = Object.entries(element.attribs)
    .map(([name, value]) => ` ${name}="${value ?? ''}"`)
    .join('');
  return `<${element.name}${attributes}>`;
}

// Visits every node of a php-parser tree with the nearest node above it.
function visitPhp(
  node: unknown,
  visit: (node: PhpNode, parent: PhpNode | null) => void,
  parent: PhpNode | null = null,
): void {
  if (Array.isArray(node)) {
    for (const child of node) visitPhp(child, visit, parent);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const isNode = typeof (node as PhpNode).kind === 'string';
  if (isNode) visit(node as PhpNode, parent);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'loc') {
      visitPhp(value, visit, isNode ? (node as PhpNode) : parent);
    }
  }
}

function collectCall(call: PhpNode, usage: PhpUsage): void {
  const what = call.what as PhpNode;
  const lookup =
    what.kind === 'propertylookup' || what.kind === 'nullsafepropertylookup';
  if (lookup && what.offset?.kind === 'identifier') {
    usage.methods.push(String(what.offset.name));
    return;
  }
  const name = what.kind === 'name' ? String(what.name) : phpSource(what);
  usage.functions.push(name);
  const hook = call.arguments?.[0];
  if (PHP_HOOKS.includes(name) && hook !== undefined) {
    usage.hooks.push(
      hook.kind === 'string' ? String(hook.value) : phpSource(hook),
    );
  }
}

function phpSource(node: PhpNode): string {
  return node.loc?.source ?? node.kind;
}

function lintPhp(source: string): void {
  if (!hasPhp() || linted.has(source)) return;
  const result = spawnSync('php', ['-n', '-l'], {
    input: source,
    encoding: 'utf8',
    timeout: PHP_TIMEOUT_MS,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    const output = `${result.stdout}\n${result.stderr}`;
    const message =
      output
        .split('\n')
        .find((line) => line.trim() !== '')
        ?.trim() ?? '';
    const line = /on line (\d+)/.exec(message);
    throw problem(
      'PHP',
      `php -l: ${message}`,
      line ? lineOf(source, Number(line[1])) : firstLine(source),
    );
  }
  linted.add(source);
}

function hasPhp(): boolean {
  if (phpOnPath === undefined) {
    const result = spawnSync('php', ['--version'], { timeout: PHP_TIMEOUT_MS });
    phpOnPath = result.error === undefined && result.status === 0;
  }
  return phpOnPath;
}

function diagnosticProblem(language: string, diagnostic: ts.Diagnostic): Error {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  const { file, start } = diagnostic;
  if (file === undefined || start === undefined)
    return problem(language, message, '');
  const { line } = file.getLineAndCharacterOfPosition(start);
  return problem(language, message, lineOf(file.text, line + 1));
}

function isString(node: LiquidHtmlNode): node is LiquidString {
  return node.type === NodeTypes.String;
}

// The values in source order, each once.
function inOrder(found: Found[]): string[] {
  return [
    ...new Set(found.toSorted((a, b) => a.at - b.at).map((f) => f.value)),
  ];
}

function problem(language: string, text: string, place: string): Error {
  const excerpt = place.length > 80 ? `${place.slice(0, 77)}...` : place;
  return new Error(`${language}: ${text} at ${JSON.stringify(excerpt)}`);
}

function lineOf(source: string, line: number): string {
  return source.split('\n')[line - 1] ?? '';
}

function lineAt(source: string, index: number): string {
  const start = source.slice(0, index).lastIndexOf('\n') + 1;
  return source.slice(start).split('\n')[0];
}

function firstLine(source: string): string {
  return source.split('\n')[0];
}
