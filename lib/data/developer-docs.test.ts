import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeReport } from '@/test/helpers/report';
import { repoPath } from '@/test/helpers/repo';
import { TOOL_NAMES } from '../agents/spec';
import { BANNED_WORDS } from './banned-words';
import { API_ERRORS, REPORT_FIELDS, TOOL_RETURNS } from './developer-docs';

const FROM_SITE = [
  'detection.theme',
  'samplePage',
  'checks[].summary',
  'checks[].details',
  'botView.excerpt',
  'fetches[].url',
  'fixContext',
];

const CODE_FILES = [
  'app/api/audit/route.ts',
  'app/api/_lib/request.ts',
  'lib/server/admission.ts',
];

// Whether `path` names a value of `value`: a key that holds null counts, and `[]` reads each
// entry of an array, of which at least one must hold the rest of the path.
function exists(value: unknown, segments: readonly string[]): boolean {
  if (segments.length === 0) return true;
  const [first, ...rest] = segments;
  if (first.endsWith('[]')) {
    const key = first.slice(0, -2);
    const list = (value as Record<string, unknown>)[key];
    return (
      Array.isArray(list) &&
      list.length > 0 &&
      list.some((entry) => exists(entry, rest))
    );
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, first) &&
    exists((value as Record<string, unknown>)[first], rest)
  );
}

function segmentsOf(path: string): string[] {
  return path.split('.');
}

describe('REPORT_FIELDS', () => {
  const report = makeReport();
  const paths = REPORT_FIELDS.flatMap((row) => row.fields);

  it('names fields a report has', () => {
    for (const path of paths) {
      expect(exists(report, segmentsOf(path)), path).toBe(true);
    }
  });

  it('leaves no part of a report out', () => {
    const firsts = new Set(
      paths.map((path) => segmentsOf(path)[0].replace(/\[\]$/, '')),
    );
    expect([...firsts].toSorted()).toEqual(Object.keys(report).toSorted());
  });

  it('marks exactly the fields that hold text from the site', () => {
    expect(
      REPORT_FIELDS.filter((row) => row.fromSite).flatMap((row) => row.fields),
    ).toEqual(FROM_SITE);
  });

  it('says what each row holds in a sentence', () => {
    for (const row of REPORT_FIELDS) {
      expect(row.fields.length, row.holds).toBeGreaterThan(0);
      expect(row.holds.endsWith('.'), row.holds).toBe(true);
    }
  });
});

describe('API_ERRORS', () => {
  const code = CODE_FILES.map((file) => readFileSync(repoPath(file), 'utf8'));

  it('names codes the API answers with', () => {
    for (const row of API_ERRORS) {
      expect(
        code.some((text) => text.includes(`'${row.code}'`)),
        row.code,
      ).toBe(true);
    }
  });

  it('lists the statuses in order, each with a sentence', () => {
    const statuses = API_ERRORS.map((row) => row.status);
    expect(statuses).toEqual(statuses.toSorted((a, b) => a - b));
    for (const row of API_ERRORS) expect(row.when.endsWith('.')).toBe(true);
  });
});

describe('TOOL_RETURNS', () => {
  it('describes each tool', () => {
    expect(Object.keys(TOOL_RETURNS)).toEqual([...TOOL_NAMES]);
  });
});

describe('the developer docs', () => {
  it('hold no banned word', () => {
    const text = readFileSync(
      repoPath('lib/data/developer-docs.ts'),
      'utf8',
    ).toLowerCase();
    expect(BANNED_WORDS.filter((word) => text.includes(word))).toEqual([]);
  });
});
