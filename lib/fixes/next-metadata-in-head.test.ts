import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import {
  CONTRACT_CONTEXTS,
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { FIXTURE_CONTEXTS } from '@/test/helpers/fix-context';
import { assertNextTypes, evaluateTs } from '@/test/helpers/snippet-parsers';
import {
  HTML_LIMITED_BOTS_PATTERN,
  NEXT_DEFAULT_HTML_LIMITED_BOTS,
  fix,
} from './next-metadata-in-head';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'streamed']);
});

// Review Focus 3: the pattern replaces Next.js's built-in list, so it carries it.
describe('the htmlLimitedBots pattern', () => {
  const nextRoot = dirname(
    createRequire(import.meta.url).resolve('next/package.json'),
  );
  // Read as text: nothing is imported from next.
  const installed = readFileSync(
    join(nextRoot, 'dist/shared/lib/router/utils/html-bots.js'),
    'utf8',
  );
  const builtIn = /HTML_LIMITED_BOT_UA_RE = \/(.+)\/i;/.exec(installed)![1];
  const { code } = fix.generate(FIXTURE_CONTEXTS.streamed).snippets.nextjs!;
  const pattern = (evaluateTs(code).default as { htmlLimitedBots: RegExp })
    .htmlLimitedBots;
  // Next.js compiles the source with the i flag (V5).
  const served = new RegExp(pattern.source, 'i');

  it('copies the installed built-in list', () => {
    // Fails when a Next.js upgrade changes the list.
    expect(NEXT_DEFAULT_HTML_LIMITED_BOTS).toBe(builtIn);
  });

  it('type-checks as next.config.ts', () => {
    assertNextTypes(code, 'next.config.ts');
  });

  it('prints the exported pattern, which next.config.ts uses too', () => {
    expect(code).toContain(HTML_LIMITED_BOTS_PATTERN);
    expect(pattern.source).toBe(HTML_LIMITED_BOTS_PATTERN);
  });

  it('ends with the built-in list', () => {
    expect(pattern.source.endsWith(`|${builtIn}`)).toBe(true);
  });

  it('matches every AI crawler except Googlebot', () => {
    for (const bot of AI_BOTS.filter(
      (b) => b.class !== 'control' && b.token !== 'Googlebot',
    )) {
      expect(
        served.test(`Mozilla/5.0 (compatible; ${bot.token}/1.0)`),
        bot.token,
      ).toBe(true);
    }
  });

  it('keeps link previews on the list', () => {
    for (const agent of [
      'Slackbot-LinkExpanding 1.0',
      'Twitterbot/1.0',
      'facebookexternalhit/1.1',
      'LinkedInBot/1.0',
    ]) {
      expect(served.test(agent), agent).toBe(true);
    }
  });

  it('leaves browsers and Googlebot to streamed metadata', () => {
    expect(
      served.test(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
      ),
    ).toBe(false);
    expect(
      served.test(
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      ),
    ).toBe(false);
  });

  it('names no token twice', () => {
    const tokens = pattern.source.split('|');
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});

describe('the snippet', () => {
  it('is the only one, and the same for every context', () => {
    const { nextjs } = fix.generate(FIXTURE_CONTEXTS.streamed).snippets;
    for (const ctx of Object.values(CONTRACT_CONTEXTS)) {
      const { snippets } = fix.generate(ctx);
      expect(Object.keys(snippets)).toEqual(['nextjs']);
      expect(snippets.nextjs).toEqual(nextjs);
    }
  });

  it('says what to watch for in its caveats', () => {
    const caveats = fix
      .generate(FIXTURE_CONTEXTS.streamed)
      .snippets.nextjs!.caveats.join('\n');
    expect(caveats).toContain('between Next.js versions');
    expect(caveats).toContain(
      'node_modules/next/dist/shared/lib/router/utils/html-bots.js',
    );
    expect(caveats).toContain('htmlLimitedBots: /.*/');
    expect(caveats).toContain('every visitor');
    expect(caveats).toContain('longer response times');
    expect(caveats).toContain('existing next.config.ts');
  });
});
