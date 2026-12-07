import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BANNED_WORDS } from '@/lib/data/banned-words';
import { POLICY } from '@/lib/data/policy-facts';
import { SOURCES } from '@/lib/data/sources';
import { FIX_IDS } from '@/lib/ids';
import { repoPath } from '@/test/helpers/repo';

// The rules every document of the repository keeps (rules L1 to L4 and S8 of the Milestone 5
// plan). `docs/decisions.md` is the record of the work, not a document for readers, and the
// plans and specs under `docs/superpowers/` are not documents either.

/** The documents, as paths from the repository root, as far as they exist. */
const DOCUMENTS: string[] = [
  'README.md',
  'SECURITY.md',
  ...readdirSync(repoPath('docs'))
    .filter((name) => name.endsWith('.md') && name !== 'decisions.md')
    .map((name) => `docs/${name}`),
].filter((file) => existsSync(repoPath(file)));

/** The documents in the author's own voice, where launch placeholders belong. */
const FIRST_PERSON = new Set(['docs/case-study.md', 'docs/launch-kit.md']);

/** The account name on LICENSE's copyright line, read so that this file never spells it. */
const ACCOUNT = (() => {
  const license = readFileSync(repoPath('LICENSE'), 'utf8');
  const line = license.split('\n').find((text) => text.startsWith('Copyright'));
  const name = /github\.com\/([\w-]+)/.exec(line ?? '')?.[1];
  if (!name) throw new Error('LICENSE names no account on its copyright line');
  return name;
})();

const SOURCE_URLS = new Set(Object.values(SOURCES).map((source) => source.url));

type Rule = (file: string, text: string) => string[];

/**
 * One problem, named by file and line, per match of `pattern` that `problem` gives a
 * message for.
 */
function matches(
  file: string,
  text: string,
  pattern: RegExp,
  problem: (match: RegExpExecArray) => string | null,
): string[] {
  const found: string[] = [];
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(
      new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`),
    )) {
      const message = problem(match);
      if (message !== null) found.push(`${file}:${index + 1}: ${message}`);
    }
  });
  return found;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const s8: Rule = (file, text) =>
  BANNED_WORDS.flatMap((word) =>
    matches(
      file,
      text,
      new RegExp(escapeRegExp(word), 'i'),
      (m) => `banned word "${m[0]}"`,
    ),
  );

const l2: Rule = (file, text) => [
  ...matches(file, text, /\b(?:we|our|ours)\b/i, (m) => `"${m[0]}"`),
  ...matches(file, text, /\bus\b/, (m) => `"${m[0]}"`),
];

const l3: Rule = (file, text) => [
  ...matches(file, text, /[\w.%+-]+@((?:[\w-]+\.)+[a-z]{2,})\b/i, (m) =>
    m[1].toLowerCase().endsWith('.example') ? null : `e-mail address ${m[0]}`,
  ),
  ...matches(
    file,
    text,
    /\+\d[\d ().-]{6,}\d/,
    (m) => `telephone number ${m[0]}`,
  ),
  ...matches(
    file,
    text,
    new RegExp(`\\b${escapeRegExp(ACCOUNT)}\\b`, 'i'),
    () => 'the account name of LICENSE',
  ),
];

function allowedHost(host: string): boolean {
  return (
    host.endsWith('.example') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'daveloper.space' ||
    host.endsWith('.daveloper.space')
  );
}

/** Whether a relative link target names a file of the repository. */
function linkResolves(file: string, target: string): boolean {
  const path = target.split('#')[0];
  if (path === '') return true;
  const decoded = decodeURI(path);
  const absolute = decoded.startsWith('/')
    ? repoPath(decoded.slice(1))
    : resolve(dirname(repoPath(file)), decoded);
  return existsSync(absolute);
}

const l4: Rule = (file, text) => [
  ...matches(file, text, /\bhttps?:\/\/[^\s<>()[\]"'`]+/i, (m) => {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    const host = /^https?:\/\/([\w.*-]*)/i.exec(url)![1].toLowerCase();
    if (allowedHost(host) || SOURCE_URLS.has(url)) return null;
    return `outside address ${url}`;
  }),
  ...matches(file, text, /\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/, (m) => {
    const target = m[1];
    if (/^[a-z][a-z\d+.-]*:/i.test(target)) return null;
    return linkResolves(file, target) ? null : `link to no file: ${target}`;
  }),
];

const placeholders: Rule = (file, text) => {
  if (!FIRST_PERSON.has(file)) {
    return matches(file, text, /\[TBD/, () => 'a [TBD placeholder');
  }
  return [
    ...matches(file, text, /\[TBD[^\]\n]*\]?/, (m) =>
      /^\[TBD after launch: [^\]]+\]$/.test(m[0])
        ? null
        : `placeholder ${m[0]}`,
    ),
    ...matches(file, text, /\d\s?%/, (m) => `percentage ${m[0]}`),
    ...matches(
      file,
      text,
      /\b\d+(?:\.\d+)?[x×](?![\da-z])/i,
      (m) => `multiplier ${m[0]}`,
    ),
  ];
};

const NUMBERS: [RegExp, number, string][] = [
  [/\bat most (\d[\d,]*) fetches\b/i, POLICY.maxRequests, 'POLICY.maxRequests'],
  [
    /\bat most (\d[\d,]*) redirects\b/i,
    POLICY.maxRedirects,
    'POLICY.maxRedirects',
  ],
  [/\b(\d[\d,]*) fixes\b/i, FIX_IDS.length, 'FIX_IDS.length'],
  [/\bfor (\d[\d,]*) hours\b/i, POLICY.cacheHours, 'POLICY.cacheHours'],
  [
    /\b(\d[\d,]*) KB per request\b/i,
    POLICY.mcpBodyKilobytes,
    'POLICY.mcpBodyKilobytes',
  ],
];

const numbers: Rule = (file, text) =>
  NUMBERS.flatMap(([pattern, value, name]) =>
    matches(file, text, pattern, (m) =>
      Number(m[1].replaceAll(',', '')) === value
        ? null
        : `"${m[0]}" is not ${name} (${value})`,
    ),
  );

const RULES: [string, Rule][] = [
  ['S8: no banned word', s8],
  ['L2: no "we", "our" or "us"', l2],
  ['L3: no personal data but the name and the address of the author', l3],
  ['L4: no outside address, and no link to a file that does not exist', l4],
  [
    'L1: placeholders only of the form [TBD after launch: …], in the first-person documents',
    placeholders,
  ],
  ['L1: the numbers of the code', numbers],
];

describe('the documents', () => {
  it('include the README', () => {
    expect(DOCUMENTS).toContain('README.md');
    expect(DOCUMENTS).not.toContain('docs/decisions.md');
  });

  it.each(RULES)('keep %s', (_name, rule) => {
    const problems = DOCUMENTS.flatMap((file) =>
      rule(file, readFileSync(repoPath(file), 'utf8')),
    );
    expect(problems).toEqual([]);
  });
});

// Each rule bites: a probe text, never a probe file.
describe('the rules', () => {
  const probe = (rule: Rule, text: string, file = 'docs/deploy.md') =>
    rule(file, text);

  it('S8 finds a banned word in any letter case', () => {
    expect(probe(s8, 'Line one.\nThis will Boost your store.')).toEqual([
      'docs/deploy.md:2: banned word "Boost"',
    ]);
    expect(probe(s8, 'Botside reads the page.')).toEqual([]);
  });

  it('L2 finds "we", "our" and "ours" in any case, and a lower-case "us"', () => {
    expect(
      probe(l2, 'We built it.\nIt is our tool, and ours.\nTell us.'),
    ).toHaveLength(4);
    expect(
      probe(l2, 'Botside answers you. The US store, a weekly user, the tour.'),
    ).toEqual([]);
  });

  it('L3 finds an e-mail address, a telephone number and the account name', () => {
    expect(probe(l3, 'Write to someone@mail.test.')).toHaveLength(1);
    expect(probe(l3, 'Call +44 20 7946 0000.')).toHaveLength(1);
    expect(
      probe(l3, `See ${ACCOUNT.toUpperCase()} on the forge.`),
    ).toHaveLength(1);
    expect(
      probe(
        l3,
        'Write to owner@shop.example, run pnpm@10.28.0, add @types/node.',
      ),
    ).toEqual([]);
  });

  it('L4 finds an outside address and a link to no file', () => {
    const source = Object.values(SOURCES)[0].url;
    expect(probe(l4, 'Scan https://example.com/ now.')).toEqual([
      'docs/deploy.md:1: outside address https://example.com/',
    ]);
    expect(probe(l4, 'See [the notes](./no-such-file.md#top).')).toHaveLength(
      1,
    );
    expect(
      probe(
        l4,
        [
          `Read [the study](${source}).`,
          'Scan https://your-store.example/, http://127.0.0.1:3000 or http://localhost:3000.',
          'Hire https://daveloper.space or visit https://botside.daveloper.space.',
          'See [the record](decisions.md#milestone-5), [the README](../README.md) and [top](#top).',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('L1 keeps [TBD to the first-person documents, in one form, with no percentage or multiplier', () => {
    expect(
      probe(placeholders, 'Visitors: [TBD after launch: visitors]'),
    ).toHaveLength(1);
    const own = (text: string) =>
      probe(placeholders, text, 'docs/case-study.md');
    expect(
      own('Visitors: [TBD after launch: visitors in the first month]'),
    ).toEqual([]);
    expect(own('Visitors: [TBD: visitors]')).toHaveLength(1);
    expect(own('A 40% gain.')).toHaveLength(1);
    expect(own('It is 3x faster.')).toHaveLength(1);
    expect(own('A 1280x800 screenshot of 0x7f.')).toEqual([]);
  });

  it('L1 holds the counts to the code', () => {
    const right = [
      `at most ${POLICY.maxRequests} fetches`,
      `at most ${POLICY.maxRedirects} redirects`,
      `${FIX_IDS.length} fixes`,
      `for ${POLICY.cacheHours} hours`,
      `${POLICY.mcpBodyKilobytes} KB per request`,
    ];
    expect(probe(numbers, right.join('\n'))).toEqual([]);
    const wrong = [
      `at most ${POLICY.maxRequests + 1} fetches`,
      `at most ${POLICY.maxRedirects + 1} redirects`,
      `${FIX_IDS.length + 1} fixes`,
      `for ${POLICY.cacheHours + 1} hours`,
      `${POLICY.mcpBodyKilobytes + 1} KB per request`,
    ];
    expect(probe(numbers, wrong.join('\n'))).toHaveLength(5);
  });
});
