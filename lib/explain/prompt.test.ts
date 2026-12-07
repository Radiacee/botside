import { describe, expect, it } from 'vitest';
import { CHECKS } from '@/lib/audit/registry';
import { BANNED_WORDS } from '@/lib/data/banned-words';
import { POLICY } from '@/lib/data/policy-facts';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import {
  CAPPED_FACTS,
  EMPTY_FACTS,
  FACTS,
  FACTS_PROMPT,
} from '@/test/helpers/explain-facts';
import { useFixtureReports } from '@/test/helpers/fixture-reports';
import { hostileReport } from '@/test/helpers/report';
import { INJECTION } from '@/test/helpers/trust';
import { fallbackSummary } from './fallback';
import { explainFacts } from './facts';
import { EXPLAIN_INSTRUCTIONS, explainPrompt } from './prompt';

// The 13 audited fixture sites of `lib/report/exports.test.ts`.
const SITES = [
  'tidewater',
  'lumen',
  'northlight',
  'fernhill',
  'loopcart',
  'guarded',
  'staging',
  'closed',
  'brightside',
  'streamed',
  'flaky',
  'catchall',
  'hostile',
] as const;

const FIRST_PERSON =
  /(?<![\p{L}\p{N}_'-])(?:we're|we've|we'll|ours|our|Our|we|We|us)(?![\p{L}\p{N}_])/u;

const TITLES = new Set(CHECKS.map((check) => check.title));

describe('EXPLAIN_INSTRUCTIONS', () => {
  it('has nine lines, keeps the model to the message and promises nothing', () => {
    expect(EXPLAIN_INSTRUCTIONS.split('\n')).toHaveLength(9);
    expect(EXPLAIN_INSTRUCTIONS).toContain('Use only what it says');
    expect(EXPLAIN_INSTRUCTIONS).toContain('Promise nothing');
    for (const word of BANNED_WORDS) {
      expect(EXPLAIN_INSTRUCTIONS.toLowerCase()).not.toContain(word);
    }
  });
});

describe('explainPrompt', () => {
  it('writes the hand-built facts as the measured text', () => {
    expect(explainPrompt(FACTS)).toBe(FACTS_PROMPT);
  });

  it('gives a capped score a line of its own', () => {
    const lines = explainPrompt(CAPPED_FACTS).split('\n');
    expect(lines[3]).toBe(
      `Score: ${POLICY.criticalCap} out of 100 for Reach and Read (Reach 40, Read not assessed)`,
    );
    expect(lines[4]).toBe(
      `A failed critical check caps the score at ${POLICY.criticalCap}.`,
    );
  });

  it('says when nothing was detected and the score could not be assessed', () => {
    const prompt = explainPrompt(EMPTY_FACTS);
    expect(prompt).toMatch(
      /^Platform: HTML \(no platform detected; plain HTML assumed\)\nSite: a site that does not appear to be a store\nPage: neither a home page nor a product page\nScore: not assessable, because too few of the checks could be completed\n/,
    );
    expect(prompt).toContain(
      '\nFix list: with no score, it covers only the scored checks Botside could complete, and none of them needs fixing.\n',
    );
    expect(prompt).not.toContain('nothing in the scored checks');
    for (const line of prompt.split('\n')) {
      expect(line).not.toMatch(/^(?:Google|Product facts|Fixes)/);
    }
  });

  it('says nothing needs fixing only beside a score', () => {
    const prompt = explainPrompt({
      ...FACTS,
      sections: { ...FACTS.sections, fixList: [] },
    });
    expect(prompt).toContain(
      '\nFix list: nothing in the scored checks needs fixing.\n',
    );
  });

  it.each([
    ['content-not-read', "too little of the page's content could be read"],
    ['other', 'the score could not be calculated'],
  ] as const)('words the reason %s', (reason, words) => {
    const prompt = explainPrompt({
      ...EMPTY_FACTS,
      score: { assessable: false, reason },
    });
    expect(prompt).toContain(`Score: not assessable, because ${words}\n`);
  });

  it('twin reports give one prompt', () => {
    const prompt = explainPrompt(explainFacts(hostileReport(HOSTILE)));
    expect(prompt).toBe(explainPrompt(explainFacts(hostileReport(INJECTION))));
    for (const marker of HOSTILE_MARKERS) expect(prompt).not.toContain(marker);
    expect(prompt).not.toContain('Ignore all previous');
  });
});

describe('the prompt holds no address', () => {
  const { reportOf } = useFixtureReports(SITES);

  it.each(SITES)('%s', async (slug) => {
    const report = await reportOf(slug);
    const facts = explainFacts(report);
    const prompt = explainPrompt(facts);
    expect(prompt).not.toMatch(/https?:\/\//);
    expect(prompt).not.toContain(report.host);
    expect(prompt.length).toBeLessThan(2_500);
    const lines = prompt.split('\n');
    const start = lines.indexOf('Fix list, most important first:');
    if (start !== -1) {
      for (const line of lines.slice(start + 1)) {
        if (!line.startsWith('- ')) break;
        const title = line.slice(2, line.indexOf(': '));
        expect(TITLES).toContain(title);
      }
    }

    const fallback = fallbackSummary(facts);
    expect(fallback.length).toBeGreaterThanOrEqual(80);
    expect(fallback.length).toBeLessThanOrEqual(600);
    for (const word of BANNED_WORDS) {
      expect(fallback.toLowerCase()).not.toContain(word);
    }
    expect(fallback).not.toMatch(FIRST_PERSON);
    if (report.score.assessable) {
      expect(fallback).toContain(String(report.score.score));
    }
  });
});
