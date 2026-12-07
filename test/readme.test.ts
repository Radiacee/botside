import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POLICY } from '@/lib/data/policy-facts';
import { CHECK_IDS, FIX_IDS } from '@/lib/ids';
import { repoPath } from '@/test/helpers/repo';

// The shape of the README ("The documents" of the Milestone 5 plan, Task 10). The rules every
// document keeps are in `test/docs.test.ts`; this file adds what only the README must hold,
// and ties its test counts to the verification run recorded in `docs/decisions.md` (L1).

function read(file: string): string {
  return readFileSync(repoPath(file), 'utf8');
}

/** The lines of `text` outside fenced code blocks. */
function proseLines(text: string): string[] {
  let fenced = false;
  return text.split('\n').filter((line) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return false;
    }
    return !fenced;
  });
}

/** The titles of the `##` headings, in order. */
function headings(text: string): string[] {
  return proseLines(text)
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3).trim());
}

/** The text under the heading `## title`, up to the next `##` heading; '' when there is none. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${title}`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/**
 * The first number that follows the first occurrence of `word` in `text`, as a number
 * (`4,094` is 4094); null when there is none.
 */
function numberAfter(text: string, word: string): number | null {
  const flat = text.replace(/\s+/g, ' ');
  const at = flat.search(new RegExp(`\\b${word}\\b`, 'i'));
  if (at === -1) return null;
  const match = /\d[\d,]*/.exec(flat.slice(at + word.length));
  return match ? Number(match[0].replaceAll(',', '')) : null;
}

/** Every file under `dir` (relative to the repository), recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(repoPath(dir)).flatMap((name) => {
    const path = join(dir, name);
    return statSync(repoPath(path)).isDirectory() ? filesUnder(path) : [path];
  });
}

const isCode = (path: string) =>
  /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path);

const README = read('README.md');
const VERIFICATION = (() => {
  const record = read('docs/decisions.md');
  const heading = record
    .split('\n')
    .find((line) => line.startsWith('## Milestone 5, verification'));
  return heading === undefined ? '' : section(record, heading.slice(3));
})();

describe('README.md', () => {
  it('has the sections of "The documents", in order', () => {
    expect(headings(README)).toEqual([
      'What it does',
      'Evidence, not hype',
      'How a scan works',
      'Architecture',
      'Security',
      'Tests',
      'Develop',
      'Deploy',
      'Documents',
      'License',
    ]);
  });

  it('is no longer marked as work in progress', () => {
    expect(README).not.toMatch(/^.*Work in progress.*$/im);
  });

  it.each(['landing', 'report', 'fix'])(
    'shows the screenshot %s.png with alternative text',
    (name) => {
      const image = new RegExp(
        `!\\[([^\\]]*)\\]\\(docs/screenshots/${name}\\.png\\)`,
      ).exec(README);
      expect(image, name).not.toBeNull();
      expect(image![1].trim().length).toBeGreaterThanOrEqual(10);
    },
  );

  // The route table's rows, and every method an API route exports as a function of its own
  // (the MCP route serves every method from one handler, and its row names POST).
  const routeRows = proseLines(README).filter((line) => /^\| `/.test(line));
  const apiMethods = readdirSync(repoPath('app/api'))
    .filter((name) => !name.startsWith('_'))
    .flatMap((name) =>
      [
        ...read(`app/api/${name}/route.ts`).matchAll(
          /^export async function (GET|POST)\b/gm,
        ),
      ].map((m) => `${m[1]} /api/${name}`),
    );

  it.each(apiMethods)('names %s in the route table', (route) => {
    expect(routeRows.some((row) => row.includes(`\`${route}\``))).toBe(true);
  });

  it('says that POST /api/catalog fetches, as many times as POLICY allows', () => {
    const row = routeRows.find((line) =>
      line.startsWith('| `POST /api/catalog`'),
    );
    expect(row).toBeDefined();
    expect(row).toContain(`at most ${POLICY.catalogRequests} requests`);
    expect(
      routeRows.filter((line) => /never fetches/i.test(line)),
    ).not.toContainEqual(expect.stringContaining('POST'));
  });

  it('counts the checks and the fixes as the code does', () => {
    expect(README).toContain(`${CHECK_IDS.length} checks`);
    expect(README).toContain(`${FIX_IDS.length} fixes`);
  });

  it.each(['unit', 'end-to-end', 'launch'])(
    'gives the %s test count that the verification run recorded',
    (word) => {
      const recorded = numberAfter(VERIFICATION, word);
      expect(recorded, `docs/decisions.md, ${word}`).not.toBeNull();
      expect(numberAfter(section(README, 'Tests'), word)).toBe(recorded);
    },
  );

  // The variables `test/docs-ops.test.ts` collects: every one the code reads.
  const variables = [
    ...new Set(
      [
        ...filesUnder('app').filter(isCode),
        ...filesUnder('lib').filter(isCode),
        'fixtures/manifest.ts',
      ].flatMap((file) => read(file).match(/BOTSIDE_[A-Z_]+/g) ?? []),
    ),
    'AI_GATEWAY_API_KEY',
  ].sort();

  it.each(variables)('names %s in the table under Deploy', (name) => {
    const rows = section(README, 'Deploy')
      .split('\n')
      .filter((line) => line.startsWith('|'));
    expect(rows.some((row) => row.includes(`\`${name}\``))).toBe(true);
  });

  it.each([
    'SECURITY.md',
    'docs/deploy.md',
    'docs/calibration.md',
    'docs/case-study.md',
    'docs/decisions.md',
    'docs/superpowers/specs/2026-12-05-botside-design.md',
  ])('links %s', (file) => {
    expect(README).toContain(`](${file})`);
  });
});

describe('numberAfter', () => {
  it('reads the first number after the word, with thousands separators', () => {
    expect(numberAfter('Unit tests: 4,094 passed, 1 skipped', 'unit')).toBe(
      4094,
    );
    expect(numberAfter('ran 3, then end-to-end\n120 tests', 'end-to-end')).toBe(
      120,
    );
    expect(numberAfter('no such word 5', 'launch')).toBeNull();
    expect(numberAfter('launch checks, none', 'launch')).toBeNull();
  });
});
