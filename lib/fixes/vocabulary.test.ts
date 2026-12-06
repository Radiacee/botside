import { describe, expect, it } from 'vitest';
import {
  FIXTURE_CONTEXTS,
  HOSTILE,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  SEO_PLUGIN_NAMES,
  TRAINING_TOKENS,
  WEBFLOW_SEO_SETTINGS,
  blockedCrawlers,
  knownBots,
  knownChallengeVendor,
  knownVendors,
  platformName,
  trainingOptOut,
} from './vocabulary';
import { FIXES } from './registry';

describe('knownBots', () => {
  it('keeps exact tokens of the given classes, in AI_BOTS order', () => {
    expect(
      knownBots([HOSTILE, 'GPTBot', 'gptbot', 'PerplexityBot'], 'training').map(
        (b) => b.token,
      ),
    ).toEqual(['GPTBot']);
    expect(
      knownBots(['PerplexityBot', 'GPTBot', 'Nutch']).map((b) => b.token),
    ).toEqual(['GPTBot', 'PerplexityBot']);
  });
});

describe('blockedCrawlers and trainingOptOut', () => {
  it('read the blocked search and user bots, and the training opt-out', () => {
    expect(blockedCrawlers(FIXTURE_CONTEXTS.lumen)).toEqual(['PerplexityBot']);
    expect(trainingOptOut(FIXTURE_CONTEXTS.lumen)).toEqual([
      'GPTBot',
      'ClaudeBot',
    ]);
  });

  it('see no opt-out on a site that also blocks a core search crawler', () => {
    expect(trainingOptOut(FIXTURE_CONTEXTS.closed)).toEqual([]); // Googlebot is blocked too
  });

  it('let no unknown token through', () => {
    expect(blockedCrawlers(hostileContext())).toEqual([]);
    expect(trainingOptOut(hostileContext())).toEqual([]);
  });

  it('list the blocked search and user bots together, in AI_BOTS order', () => {
    const ctx = makeFixContext({
      robots: {
        blockedSearch: ['PerplexityBot', 'OAI-SearchBot'],
        blockedUser: ['ChatGPT-User'],
        blockedTraining: ['GPTBot'],
      },
    });

    expect(blockedCrawlers(ctx)).toEqual([
      'OAI-SearchBot',
      'ChatGPT-User',
      'PerplexityBot',
    ]);
  });
});

describe('TRAINING_TOKENS', () => {
  it('lists the training and control tokens in AI_BOTS order', () => {
    expect(TRAINING_TOKENS).toEqual([
      'GPTBot',
      'ClaudeBot',
      'Google-Extended',
      'Applebot-Extended',
      'meta-externalagent',
      'Amazonbot',
      'CCBot',
    ]);
  });
});

describe('knownVendors, knownChallengeVendor and platformName', () => {
  it('pass only names Botside itself detects', () => {
    expect(knownVendors(['Judge.me', HOSTILE])).toEqual(['Judge.me']);
    expect(knownChallengeVendor('Cloudflare')).toBe('Cloudflare');
    expect(knownChallengeVendor(HOSTILE)).toBeNull();
    expect(knownChallengeVendor(null)).toBeNull();
    expect(platformName('nextjs')).toBe('Next.js');
  });
});

describe('SEO_PLUGIN_NAMES', () => {
  it('names each SEO plugin Botside detects', () => {
    expect(SEO_PLUGIN_NAMES).toEqual({
      yoast: 'Yoast SEO',
      rankmath: 'Rank Math',
    });
  });
});

describe('WEBFLOW_SEO_SETTINGS', () => {
  const contexts = [makeFixContext(), ...Object.values(FIXTURE_CONTEXTS)];
  const generated = contexts.flatMap((ctx) =>
    FIXES.map((fix) => fix.generate(ctx)),
  );

  it("is the one name every Webflow snippet gives Webflow's SEO settings", () => {
    const webflow = generated
      .map((fix) => [fix.id, fix.snippets.webflow?.code ?? ''] as const)
      .filter(([, code]) => code.includes('Site settings'));
    expect(new Set(webflow.map(([id]) => id))).toEqual(
      new Set([
        'agents-files',
        'sitemap',
        'robots-ai-rules',
        'robots-unblock-policies',
        'content-signals',
      ]),
    );
    for (const [id, code] of webflow) {
      expect(code, id).toContain(WEBFLOW_SEO_SETTINGS);
    }
  });

  it('is never called "under SEO" on any platform', () => {
    for (const fix of generated) {
      for (const [platform, snippet] of Object.entries(fix.snippets)) {
        expect(snippet.code, `${fix.id} ${platform}`).not.toContain(
          'under SEO',
        );
      }
    }
  });
});
