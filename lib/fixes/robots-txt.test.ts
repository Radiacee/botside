import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { isAllowed } from '@/lib/parse/robots';
import { assertRobotsTxt } from '@/test/helpers/snippet-parsers';
import { baselineRobotsTxt, optOutGroup } from './robots-txt';
import { TRAINING_TOKENS } from './vocabulary';

const SITEMAP = 'https://lumen-candle.example/sitemap.xml';

// Every input shape: with and without an opt-out, with and without a sitemap.
const VARIANTS = [
  { optOut: ['GPTBot', 'ClaudeBot'], sitemap: SITEMAP },
  { optOut: ['GPTBot', 'ClaudeBot'], sitemap: null },
  { optOut: [], sitemap: SITEMAP },
  { optOut: [], sitemap: null },
];

describe('optOutGroup', () => {
  it('names each token in one group that disallows the whole site', () => {
    expect(optOutGroup(['GPTBot'])).toBe('User-agent: GPTBot\nDisallow: /\n');
    expect(optOutGroup(['GPTBot', 'ClaudeBot'])).toBe(
      'User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n',
    );
  });

  it('is empty without tokens', () => {
    expect(optOutGroup([])).toBe('');
  });

  it('writes only training tokens, in AI_BOTS order', () => {
    expect(
      optOutGroup(['PerplexityBot', 'Nutch\nAllow: /', 'ClaudeBot', 'GPTBot']),
    ).toBe('User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n');
    expect(optOutGroup(['Googlebot', 'OAI-SearchBot'])).toBe('');
  });
});

describe('baselineRobotsTxt', () => {
  it('lets every crawler in, opts out of AI training, then names the sitemap', () => {
    expect(
      baselineRobotsTxt({ optOut: ['GPTBot', 'ClaudeBot'], sitemap: SITEMAP }),
    )
      .toBe(`# Rules for every crawler, AI search crawlers and assistants included.
# A group that names one crawler replaces these rules for that crawler,
# so keep any rule you still need in this group.
User-agent: *
Allow: /

# AI training opt-out. It does not affect AI search.
User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /

Sitemap: https://lumen-candle.example/sitemap.xml
`);
  });

  it('comments out an optional opt-out without tokens, and leaves out a missing sitemap', () => {
    expect(baselineRobotsTxt({ optOut: [], sitemap: null }))
      .toBe(`# Rules for every crawler, AI search crawlers and assistants included.
# A group that names one crawler replaces these rules for that crawler,
# so keep any rule you still need in this group.
User-agent: *
Allow: /

# Optional: opt out of AI model training. It does not affect AI search.
# To use it, delete the "# " in front of the lines below.
# User-agent: GPTBot
# User-agent: ClaudeBot
# User-agent: Google-Extended
# User-agent: Applebot-Extended
# User-agent: meta-externalagent
# User-agent: Amazonbot
# User-agent: CCBot
# Disallow: /
`);
  });

  it('gives a file that both robots parsers read alike, for every input shape', () => {
    for (const input of VARIANTS) {
      expect(() => assertRobotsTxt(baselineRobotsTxt(input))).not.toThrow();
    }
  });

  it('opts out exactly the training tokens once the optional block is uncommented', () => {
    const lines = baselineRobotsTxt({ optOut: [], sitemap: SITEMAP }).split(
      '\n',
    );
    const start = lines.findIndex((line) => line.startsWith('# To use it')) + 1;
    const uncommented = lines
      .map((line, index) =>
        index >= start && line.startsWith('# ') ? line.slice(2) : line,
      )
      .join('\n');
    const file = assertRobotsTxt(uncommented);

    expect(
      AI_BOTS.filter((bot) => !isAllowed(file, bot.token, '/').allowed).map(
        (bot) => bot.token,
      ),
    ).toEqual(TRAINING_TOKENS);
    expect(isAllowed(file, '*', '/').allowed).toBe(true);
    expect(file.sitemaps).toEqual([SITEMAP]);
  });

  it('writes the sitemap only as safeUrl gives it (S4)', () => {
    expect(
      baselineRobotsTxt({
        optOut: [],
        sitemap: 'https://lumen-candle.example/sitemap.xml\nDisallow: /',
      }),
    ).toContain(
      '\n\nSitemap: https://lumen-candle.example/sitemap.xmlDisallow:%20/\n',
    );
    expect(
      baselineRobotsTxt({ optOut: [], sitemap: 'javascript:alert(1)' }),
    ).not.toContain('Sitemap:');
  });
});
