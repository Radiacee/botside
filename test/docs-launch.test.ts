import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { CHECK_IDS, FIX_IDS, PLATFORMS } from '@/lib/ids';
import { clientEmail } from '@/lib/report/client-email';
import { repoPath } from '@/test/helpers/repo';
import { makeReport } from '@/test/helpers/report';

// The shape of the case study and the launch kit ("The documents" of the Milestone 5 plan,
// Task 9). `test/docs.test.ts` holds both to the rules every document keeps; this file adds
// what only these two must hold.

/** The public address of the deployment that the launch texts send readers to. */
const SITE = 'https://botside.daveloper.space';

const PLACEHOLDER = /\[TBD after launch: [^\]\n]+\]/g;

function read(file: string): string {
  return readFileSync(repoPath(file), 'utf8');
}

/** The `##` sections of a document, by heading, in order. */
function sections(text: string): [string, string][] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const end = part.indexOf('\n');
      return [part.slice(0, end).trim(), part.slice(end + 1)];
    });
}

function section(text: string, heading: string): string {
  const found = sections(text).find(([name]) => name === heading);
  if (!found) throw new Error(`no section "${heading}"`);
  return found[1];
}

/** The contents of the fenced blocks of a section. */
function blocks(text: string): string[] {
  return [...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/gm)].map(
    (match) => match[1],
  );
}

function words(text: string): number {
  return text.split(/\s+/).filter((word) => word !== '').length;
}

/** The value of a `Label:` line of a block. */
function field(block: string, label: string): string {
  const line = block.split('\n').find((text) => text.startsWith(`${label}:`));
  if (line === undefined) throw new Error(`no "${label}:" line`);
  return line.slice(label.length + 1).trim();
}

describe('docs/case-study.md', () => {
  const text = read('docs/case-study.md');

  it('has the nine sections of the outline, in order', () => {
    expect(sections(text).map(([name]) => name)).toEqual([
      'The problem',
      'What I built',
      'How it works',
      'Decisions that shaped it',
      'What the tests caught',
      'Botside audits itself',
      'In numbers',
      'After launch',
      'What comes next',
    ]);
  });

  it('gives the counts of the code', () => {
    expect(text).toContain(`${CHECK_IDS.length} checks`);
    expect(text).toContain(`${FIX_IDS.length} fixes`);
    expect(text).toContain(`${PLATFORMS.length} platforms`);
  });

  it('leaves every number after launch to a placeholder', () => {
    const after = section(text, 'After launch');
    expect(after.match(PLACEHOLDER)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(after.replace(PLACEHOLDER, '')).not.toMatch(/\d/);
  });

  it('is in the first person and links the author', () => {
    expect(text).toContain(AUTHOR.hireUrl);
    expect(text).toMatch(/\bI\b/);
    expect(text).not.toContain("Botside's author");
  });
});

describe('docs/launch-kit.md', () => {
  const text = read('docs/launch-kit.md');
  const PIECES = [
    'LinkedIn post',
    'Shopify Community post',
    'Upwork portfolio entry',
    'Outreach e-mail',
  ];
  const block = (heading: string): string => blocks(section(text, heading))[0];

  it('has the four pieces and the checklist, in order', () => {
    expect(sections(text).map(([name]) => name)).toEqual([
      ...PIECES,
      'Before you post',
    ]);
  });

  it.each(PIECES)('gives the %s as exactly one fenced block', (heading) => {
    expect(blocks(section(text, heading))).toHaveLength(1);
  });

  it('keeps each text to its length', () => {
    const linkedIn = words(block('LinkedIn post'));
    expect(linkedIn).toBeGreaterThanOrEqual(120);
    expect(linkedIn).toBeLessThanOrEqual(180);
    const community = words(block('Shopify Community post'));
    expect(community).toBeGreaterThanOrEqual(150);
    expect(community).toBeLessThanOrEqual(250);
  });

  it('gives the portfolio entry its four fields', () => {
    const entry = block('Upwork portfolio entry');
    expect(field(entry, 'Title').length).toBeGreaterThan(0);
    expect(field(entry, 'Title').length).toBeLessThanOrEqual(70);
    const description = words(field(entry, 'Description'));
    expect(description).toBeGreaterThanOrEqual(80);
    expect(description).toBeLessThanOrEqual(120);
    expect(field(entry, 'Skills').length).toBeGreaterThan(0);
    expect(field(entry, 'Links')).toContain(SITE);
  });

  it("builds the outreach e-mail around the report's own e-mail", () => {
    const report = makeReport();
    const host = new URL(report.url).host;
    const { subject } = clientEmail(report);
    expect(subject.endsWith(host)).toBe(true);
    const start = subject.slice(0, subject.length - host.length).trim();

    const mail = block('Outreach e-mail');
    expect(mail).toContain(`Subject: ${start}`);
    expect(mail).toMatch(/^.*copied e-mail.*$/im);
    expect(mail).toContain(AUTHOR.bio);
    expect(mail).toContain(AUTHOR.hireUrl);
    expect(mail).toContain(
      'If this is not useful, ignore it: I will not write again.',
    );
  });

  it.each(PIECES.slice(0, 3))(
    'sends the reader of the %s to the site',
    (heading) => {
      expect(block(heading)).toContain(SITE);
    },
  );

  it.each(PIECES)('promises nothing in the %s', (heading) => {
    const piece = block(heading);
    expect(piece).not.toMatch(/\d\s?%/);
    expect(piece).not.toMatch(/\b(?:visibility|rankings?|traffic|sales)\b/i);
  });

  it('asks for the report link to be opened while the report is cached', () => {
    expect(section(text, 'Before you post')).toContain(
      `${POLICY.cacheHours} hours`,
    );
  });

  it('asks for the self-description to be checked against the About line', () => {
    expect(section(text, 'Before you post')).toContain('`AUTHOR.bio`');
  });

  it('is in the first person', () => {
    expect(text).toMatch(/\bI\b/);
  });
});
