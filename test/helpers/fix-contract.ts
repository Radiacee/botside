import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { fixMeta } from '@/lib/fixes/meta';
import { knownBots } from '@/lib/fixes/vocabulary';
import { PLATFORMS, type FixId, type Platform } from '@/lib/ids';
import type { Fix, FixContext, FixGenerator, Snippet } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  HOSTILE_MARKERS,
  blankContext,
  deepFreeze,
  hostileContext,
  makeFixContext,
  plainContext,
} from './fix-context';
import { liquidApiProblems, phpApiProblems } from './platform-apis';
import {
  assertInstructions,
  assertLiquid,
  assertPhp,
  assertSnippet,
} from './snippet-parsers';

/** What a fix gives for a platform: a snippet of this kind, language and file name, or nothing. */
export type Cell = {
  kind: 'code' | 'instructions';
  lang: Snippet['lang'];
  filename?: string;
} | null;

const INSTRUCTIONS: Cell = { kind: 'instructions', lang: 'md' };
const INSTRUCTIONS_ONLY = row(
  INSTRUCTIONS,
  INSTRUCTIONS,
  INSTRUCTIONS,
  INSTRUCTIONS,
  INSTRUCTIONS,
);

/** The plan's "Fix matrix", each row in the table's column order (see `row`). */
export const FIX_MATRIX: Readonly<Record<FixId, Record<Platform, Cell>>> =
  deepFreeze<Record<FixId, Record<Platform, Cell>>>({
    'robots-ai-rules': row(
      code('liquid', 'templates/robots.txt.liquid'),
      code('txt', 'robots.txt'),
      code('php', 'botside-robots.php'),
      INSTRUCTIONS,
      code('tsx', 'app/robots.ts'),
    ),
    'robots-unblock-policies': row(
      code('liquid', 'templates/robots.txt.liquid'),
      INSTRUCTIONS,
      INSTRUCTIONS,
      INSTRUCTIONS,
      INSTRUCTIONS,
    ),
    'product-jsonld': row(
      code('liquid', 'snippets/botside-product-jsonld.liquid'),
      code('html'),
      code('php', 'botside-product-schema.php'),
      code('html'),
      code('tsx', 'components/product-json-ld.tsx'),
    ),
    'organization-jsonld': row(
      code('liquid', 'snippets/botside-organization-jsonld.liquid'),
      code('html'),
      code('php', 'botside-organization-schema.php'),
      code('html'),
      code('tsx', 'components/organization-json-ld.tsx'),
    ),
    'meta-open-graph': row(
      code('liquid', 'snippets/botside-meta-tags.liquid'),
      code('html'),
      code('php', 'botside-meta-tags.php'),
      INSTRUCTIONS,
      code('tsx', 'app/layout.tsx'),
    ),
    'reviews-server-rendered': row(
      code('liquid', 'snippets/botside-product-rating.liquid'),
      INSTRUCTIONS,
      INSTRUCTIONS,
      INSTRUCTIONS,
      INSTRUCTIONS,
    ),
    'next-metadata-in-head': row(
      null,
      null,
      null,
      null,
      code('tsx', 'next.config.ts'),
    ),
    'agents-files': row(
      code('liquid', 'templates/agents.md.liquid'),
      code('md', 'llms.txt'),
      INSTRUCTIONS,
      INSTRUCTIONS,
      code('tsx', 'app/llms.txt/route.ts'),
    ),
    'noindex-removal': INSTRUCTIONS_ONLY,
    sitemap: INSTRUCTIONS_ONLY,
    'app-shell-ssr': INSTRUCTIONS_ONLY,
    'bot-challenge': INSTRUCTIONS_ONLY,
    'content-signals': INSTRUCTIONS_ONLY,
    'semantic-html': INSTRUCTIONS_ONLY,
  });

/**
 * The contexts every rule runs over. `hostile` is the fixture's context, in which only the
 * site name is HOSTILE; in `all-hostile` every string is.
 */
export const CONTRACT_CONTEXTS: Readonly<Record<string, FixContext>> =
  deepFreeze({
    default: makeFixContext(),
    ...FIXTURE_CONTEXTS,
    blank: blankContext(),
    'all-hostile': hostileContext(),
  });

const RULES = [
  'matrix',
  'metadata',
  'pure',
  'parses',
  'S1',
  'inert',
  'S6',
  'hygiene',
  'S8',
] as const;
type Rule = (typeof RULES)[number];

interface Problem {
  rule: Rule;
  where: string;
  text: string;
}
type Report = (text: string) => void;

/**
 * One line for each rule the generator breaks, in the order of the rules: the rule's name,
 * where its first problem is (`<context>` or `<context>/<platform>`), the problem, and how
 * many more problems the rule found. Never throws: a generator that throws breaks `pure`.
 */
export function contractProblems(fix: FixGenerator): string[] {
  const problems = findProblems(fix);
  return RULES.flatMap((rule) => {
    const [first, ...more] = problems.filter((found) => found.rule === rule);
    if (first === undefined) return [];
    const count = more.length > 0 ? ` (and ${more.length} more)` : '';
    return [`${rule}: ${first.where}: ${first.text}${count}`];
  });
}

/** Registers `describe('fix contract')` with one test per rule, which expects no line for it. */
export function describeFixContract(fix: FixGenerator): void {
  let lines: string[] | undefined;
  describe('fix contract', () => {
    for (const rule of RULES) {
      it(rule, () => {
        lines ??= contractProblems(fix);
        expect(lines.filter((line) => line.startsWith(`${rule}: `))).toEqual(
          [],
        );
      });
    }
  });
}

// Absolute, so the files sit beside the fix tests whichever test file calls.
const SNAPSHOTS = fileURLToPath(
  new URL('../../lib/fixes/__snapshots__/', import.meta.url),
);

/**
 * Compares, for each named context and each platform the fix has a snippet for, the snippet's
 * code and caveats with `lib/fixes/__snapshots__/<fix-id>/<name>.<platform>.<lang>.txt`
 * (V7). Call it inside a test.
 */
export async function expectFixSnapshots(
  fix: FixGenerator,
  contexts: readonly string[],
): Promise<void> {
  for (const name of contexts) {
    if (!Object.hasOwn(CONTRACT_CONTEXTS, name)) {
      throw new Error(`No contract context is called "${name}"`);
    }
    const { snippets } = fix.generate(CONTRACT_CONTEXTS[name]);
    for (const platform of PLATFORMS) {
      const snippet = snippets[platform];
      if (snippet === undefined) continue;
      const file = `${fix.id}/${name}.${platform}.${snippet.lang}.txt`;
      const text = `${snippet.code}\n--- caveats ---\n${snippet.caveats.join('\n')}\n`;
      await expect(text, file).toMatchFileSnapshot(path.join(SNAPSHOTS, file));
    }
  }
}

function findProblems(fix: FixGenerator): Problem[] {
  const problems: Problem[] = [];
  const report =
    (rule: Rule, where: string): Report =>
    (text) => {
      problems.push({ rule, where, text });
    };
  for (const [name, base] of Object.entries(CONTRACT_CONTEXTS)) {
    const result = generatePurely(fix, base, report('pure', name));
    if (result === null) continue;
    checkMetadata(fix.id, result, report('metadata', name));
    checkMatrix(FIX_MATRIX[fix.id], result.snippets, (platform) =>
      report('matrix', `${name}/${platform}`),
    );
    for (const [platform, snippet] of Object.entries(result.snippets)) {
      if (snippet === undefined) continue; // the matrix rule reports it
      const where = `${name}/${platform}`;
      try {
        assertSnippet(snippet);
      } catch (error) {
        report('parses', where)(messageOf(error));
      }
      apiProblems(snippet).forEach(report('S6', where));
      hygieneProblems(snippet).forEach(report('hygiene', where));
      bannedWords(snippet).forEach(report('S8', where));
    }
    const version = (
      strings: string,
      replace: (base: FixContext) => FixContext,
    ): Fix | null =>
      generateOnce(
        fix,
        keepTokens(replace(base), base),
        report('pure', name),
        ` with ${strings} strings`,
      );
    const hostile = version('hostile', hostileContext);
    const blank = version('blank', blankContext);
    const plain = version('plain', plainContext);
    if (hostile !== null && blank !== null && plain !== null) {
      const others: [string, Fix][] = [
        ['blank', blank],
        ['plain', plain],
      ];
      compareTemplates(hostile, others, (platform) =>
        report('S1', `${name}/${platform}`),
      );
    }
    if (hostile !== null) {
      findMarkers(hostile, (platform) =>
        report('inert', platform === null ? name : `${name}/${platform}`),
      );
    }
  }
  return problems;
}

// Purity: the context is left as it was, a second call and a call with a deep-frozen copy
// give a deep-equal fix, and the fix is plain JSON data.
function generatePurely(
  fix: FixGenerator,
  base: FixContext,
  report: Report,
): Fix | null {
  const ctx = structuredClone(base);
  const first = generateOnce(fix, ctx, report);
  if (first === null) return null;
  if (!isDeepStrictEqual(ctx, base)) report('generate changed its context');
  const again = generateOnce(fix, structuredClone(base), report);
  const frozen = generateOnce(
    fix,
    deepFreeze(structuredClone(base)),
    report,
    ' on a deep-frozen context',
  );
  if (
    [again, frozen].some(
      (other) => other !== null && !isDeepStrictEqual(other, first),
    )
  ) {
    report('two calls with the same context gave different fixes');
  }
  if (!survivesJson(first)) report('the fix changes in a JSON round trip');
  return first;
}

function generateOnce(
  fix: FixGenerator,
  ctx: FixContext,
  report: Report,
  occasion = '',
): Fix | null {
  try {
    return fix.generate(ctx);
  } catch (error) {
    report(`generate threw${occasion}: ${messageOf(error)}`);
    return null;
  }
}

function survivesJson(value: unknown): boolean {
  try {
    return isDeepStrictEqual(JSON.parse(JSON.stringify(value)), value);
  } catch {
    return false;
  }
}

const METADATA = ['id', 'title', 'effort', 'role', 'why'] as const;

function checkMetadata(id: FixId, result: Fix, report: Report): void {
  const meta = fixMeta(id);
  for (const key of METADATA) {
    if (result[key] !== meta[key]) {
      report(
        `${key} is ${quote(String(result[key]))} instead of ${quote(meta[key])}`,
      );
    }
  }
}

function checkMatrix(
  cells: Record<Platform, Cell>,
  snippets: Fix['snippets'],
  report: (platform: string) => Report,
): void {
  for (const platform of PLATFORMS) {
    if (cells[platform] !== null && !Object.hasOwn(snippets, platform)) {
      report(platform)('no snippet, though the matrix has one');
    }
  }
  for (const [platform, snippet] of Object.entries(snippets)) {
    const cell = Object.hasOwn(cells, platform)
      ? cells[platform as Platform]
      : null;
    if (cell === null) {
      report(platform)('a snippet, though the matrix has none');
    } else if (snippet === undefined) {
      report(platform)('undefined instead of a snippet');
    } else {
      if (snippet.kind !== cell.kind) {
        report(platform)(
          `the kind "${snippet.kind}" instead of "${cell.kind}"`,
        );
      }
      if (snippet.lang !== cell.lang) {
        report(platform)(
          `the language "${snippet.lang}" instead of "${cell.lang}"`,
        );
      }
      if (snippet.filename !== cell.filename) {
        report(platform)(
          `the file name ${fileName(snippet.filename)} instead of ${fileName(cell.filename)}`,
        );
      }
    }
  }
}

// S6: every Liquid and PHP block is checked against the allowlist. One that does not parse
// is left to the `parses` rule.
function apiProblems(snippet: Snippet): string[] {
  const blocks =
    snippet.kind === 'instructions'
      ? fencedBlocks(snippet.code)
      : [{ lang: snippet.lang, code: snippet.code }];
  return blocks.flatMap(({ lang, code }) => {
    try {
      if (lang === 'liquid') return liquidApiProblems(assertLiquid(code));
      if (lang === 'php') return phpApiProblems(assertPhp(code));
    } catch {
      // reported by `parses`
    }
    return [];
  });
}

// A version of a base context, which S1 compares and inert reads, keeps the AI_BOTS
// tokens of each of the base's crawler lists in front of the list's replacement.
// S1 lets a snippet depend on which tokens the lists name, and code that runs only
// while a crawler is blocked must meet the replaced strings too.
function keepTokens(version: FixContext, base: FixContext): FixContext {
  const tokens = (list: readonly string[]) =>
    knownBots(list).map((bot) => bot.token);
  const { robots } = version;
  return {
    ...version,
    robots: {
      ...robots,
      blockedSearch: [
        ...tokens(base.robots.blockedSearch),
        ...robots.blockedSearch,
      ],
      blockedUser: [...tokens(base.robots.blockedUser), ...robots.blockedUser],
      blockedTraining: [
        ...tokens(base.robots.blockedTraining),
        ...robots.blockedTraining,
      ],
    },
  };
}

// S1: Liquid and PHP code is the same whatever the context's strings are. The
// version with hostile strings is compared with each of the others in turn: the
// blank one, where escape.ts and vocabulary.ts refuse every string as they do
// HOSTILE, and the plain one, where they keep every string.
function compareTemplates(
  hostile: Fix,
  others: readonly [string, Fix][],
  report: (platform: string) => Report,
): void {
  const platforms = new Set(
    [hostile, ...others.map(([, other]) => other)].flatMap((one) =>
      Object.keys(one.snippets),
    ),
  );
  for (const platform of platforms) {
    const one = template(hostile.snippets[platform as Platform]);
    for (const [strings, other] of others) {
      const two = template(other.snippets[platform as Platform]);
      if (one?.code === two?.code) continue;
      report(platform)(templateDifference(one, two, strings));
      break;
    }
  }
}

function templateDifference(
  one: Snippet | undefined,
  two: Snippet | undefined,
  strings: string,
): string {
  const lang = (one ?? two)?.lang === 'php' ? 'PHP' : 'Liquid';
  if (one === undefined || two === undefined) {
    return `${lang} code for only one of the hostile and the ${strings} context`;
  }
  const lines = [one.code.split('\n'), two.code.split('\n')];
  const at = lines[0].findIndex((line, index) => line !== lines[1][index]);
  const line = at === -1 ? lines[0].length : at;
  return `the ${lang} code differs between the hostile and the ${strings} context at line ${line + 1}: ${quote(lines[0][line] ?? '')} and ${quote(lines[1][line] ?? '')}`;
}

function template(snippet: Snippet | undefined): Snippet | undefined {
  return snippet?.lang === 'liquid' || snippet?.lang === 'php'
    ? snippet
    : undefined;
}

// inert: none of HOSTILE's markers survives into the text of the fix for the hostile version.
function findMarkers(
  fix: Fix,
  report: (platform: string | null) => Report,
): void {
  const texts: [string | null, string, string | undefined][] = [
    [null, 'title', fix.title],
    [null, 'why', fix.why],
  ];
  for (const [platform, snippet] of Object.entries(fix.snippets)) {
    if (snippet === undefined) continue;
    texts.push([platform, 'file name', snippet.filename]);
    texts.push([platform, 'code', snippet.code]);
    snippet.caveats.forEach((caveat, index) => {
      texts.push([platform, `caveat ${index + 1}`, caveat]);
    });
  }
  for (const [platform, what, text] of texts) {
    const marker = HOSTILE_MARKERS.find((one) => text?.includes(one));
    if (marker !== undefined) {
      report(platform)(`the ${what} contains ${quote(marker)}`);
    }
  }
}

const MAX_CODE = 8_000;
const MAX_CAVEATS = 5;
const MAX_CAVEAT = 300;
// The end of a sentence that another one follows on the same line.
const SENTENCE_BREAK = /[.!?]["')]* +(?=[A-Z0-9])/g;

// The plan's "Text hygiene", and every caveat ends with a full stop.
function hygieneProblems(snippet: Snippet): string[] {
  const { code, caveats } = snippet;
  const lines = code.split('\n');
  const found: string[] = [];
  const quoteFirst = (text: string, test: (line: string) => boolean) => {
    const line = lines.find(test);
    if (line !== undefined) found.push(`${text} at ${quote(line)}`);
  };
  quoteFirst('a carriage return', (line) => line.includes('\r'));
  if (!code.endsWith('\n') || code.endsWith('\n\n')) {
    found.push('code that does not end with exactly one newline');
  }
  quoteFirst('a tab', (line) => line.includes('\t'));
  quoteFirst('a trailing space', (line) => line.endsWith(' '));
  if (code.length > MAX_CODE) {
    found.push(
      `${code.length} characters of code instead of at most ${MAX_CODE.toLocaleString('en-US')}`,
    );
  }
  for (const block of indentedBlocks(snippet)) {
    const unit = block.lang === 'php' ? 4 : 2;
    const line = block.code.split('\n').find((one) => misindented(one, unit));
    if (line !== undefined) {
      found.push(
        `an indentation that is not a multiple of ${unit} at ${quote(line)}`,
      );
    }
  }
  if (caveats.length > MAX_CAVEATS) {
    found.push(`${caveats.length} caveats instead of at most ${MAX_CAVEATS}`);
  }
  caveats.forEach((caveat, index) => {
    for (const text of caveatProblems(caveat)) {
      found.push(`caveat ${index + 1} ${text}`);
    }
  });
  return found;
}

// Markdown is indented by its own rules, so only its fenced blocks are checked.
function indentedBlocks(snippet: Snippet): { lang: string; code: string }[] {
  return snippet.lang === 'md'
    ? fencedBlocks(snippet.code)
    : [{ lang: snippet.lang, code: snippet.code }];
}

// A block comment's ` * ` lines sit one space further in than the comment.
function misindented(line: string, unit: number): boolean {
  const spaces = line.length - line.replace(/^ +/, '').length;
  return spaces % unit !== 0 && !(spaces % unit === 1 && line[spaces] === '*');
}

function caveatProblems(caveat: string): string[] {
  const found: string[] = [];
  if (caveat.length > MAX_CAVEAT) {
    found.push(
      `has ${caveat.length} characters instead of at most ${MAX_CAVEAT}`,
    );
  }
  if (caveat.includes('\n')) found.push('spans more than one line');
  if (!/^[A-Z0-9]/.test(caveat)) {
    found.push('does not start with a capital letter or a digit');
  }
  if (!caveat.endsWith('.')) found.push('does not end with "."');
  const sentences = (caveat.match(SENTENCE_BREAK) ?? []).length + 1;
  if (sentences > 2) {
    found.push(`has ${sentences} sentences instead of one or two`);
  }
  return found;
}

/** The words S8 bans from every text Botside shows, in any letter case. */
export const S8_WORDS: readonly string[] = [
  'boost',
  'skyrocket',
  'supercharge',
  'dominate',
  'unlock',
  'guarantee',
  'rank higher',
  'more traffic',
  'more sales',
  '10x',
  'game-changing',
];

// S8, in any letter case.
function bannedWords(snippet: Snippet): string[] {
  const texts = snippet.caveats.map((caveat, index): [string, string] => [
    `caveat ${index + 1}`,
    caveat,
  ]);
  if (snippet.kind === 'instructions') {
    texts.push(['the instructions', snippet.code]);
  }
  return texts.flatMap(([what, text]) =>
    S8_WORDS.filter((word) => text.toLowerCase().includes(word)).map(
      (word) => `the word "${word}" in ${what}`,
    ),
  );
}

// The fenced blocks of instructions; none when they do not parse (`parses` reports that).
function fencedBlocks(markdown: string): { lang: string; code: string }[] {
  try {
    return assertInstructions(markdown).blocks;
  } catch {
    return [];
  }
}

function row(
  shopify: Cell,
  html: Cell,
  wordpress: Cell,
  webflow: Cell,
  nextjs: Cell,
): Record<Platform, Cell> {
  return { shopify, html, wordpress, webflow, nextjs };
}

function code(lang: Snippet['lang'], filename?: string): Cell {
  return filename === undefined
    ? { kind: 'code', lang }
    : { kind: 'code', lang, filename };
}

function fileName(name: string | undefined): string {
  return name === undefined ? 'none' : JSON.stringify(name);
}

function quote(text: string): string {
  return JSON.stringify(text.length > 80 ? `${text.slice(0, 77)}...` : text);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
