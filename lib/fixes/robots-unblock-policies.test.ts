import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Platform } from '@/lib/ids';
import { isAllowed } from '@/lib/parse/robots';
import type { FixContext, Snippet } from '@/lib/types';
import {
  CONTRACT_CONTEXTS,
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { makeFixContext } from '@/test/helpers/fix-context';
import { renderLiquid, robotsDrops } from '@/test/helpers/liquid-render';
import { assertRobotsTxt } from '@/test/helpers/snippet-parsers';
import { FIX_META } from './meta';
import { fix as aiRules } from './robots-ai-rules';
import { fix } from './robots-unblock-policies';
import { shopifyRobotsTemplate } from './shopify-robots';
import { trainingOptOut } from './vocabulary';

const { tidewater, lumen } = CONTRACT_CONTEXTS;
const CONTEXT_NAMES = Object.keys(CONTRACT_CONTEXTS);
const UNBLOCK_TITLE = FIX_META['robots-unblock-policies'].title;
const AI_RULES_TITLE = FIX_META['robots-ai-rules'].title;

function snippet(ctx: FixContext, platform: Platform): Snippet {
  const found = fix.generate(ctx).snippets[platform];
  if (found === undefined) throw new Error(`no ${platform} snippet`);
  return found;
}

function names(caveats: readonly string[], title: string): boolean {
  return caveats.some((caveat) => caveat.includes(`"${title}"`));
}

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'tidewater', 'lumen', 'hostile']);
});

describe('the Shopify template', () => {
  it.each(CONTEXT_NAMES)(
    'prints every default rule but the policies one, with the opt-out of %s',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];

      expect(snippet(ctx, 'shopify').code).toBe(
        shopifyRobotsTemplate({
          unblockPolicies: true,
          optOut: trainingOptOut(ctx),
        }),
      );
    },
  );

  it.each(['tidewater', 'lumen'])(
    'is the file robots-ai-rules gives %s: one file serves both fixes',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];

      expect(snippet(ctx, 'shopify').code).toBe(
        aiRules.generate(ctx).snippets.shopify?.code,
      );
    },
  );

  it('names robots-ai-rules where that fix has work to do, and is named by it', () => {
    const aiRulesCaveats = (ctx: FixContext) =>
      aiRules.generate(ctx).snippets.shopify?.caveats ?? [];

    // lumen blocks PerplexityBot and opts out of AI training.
    expect(names(snippet(lumen, 'shopify').caveats, AI_RULES_TITLE)).toBe(true);
    expect(names(aiRulesCaveats(lumen), UNBLOCK_TITLE)).toBe(true);
    // tidewater blocks no AI crawler and has no opt-out, and its report offers no robots-ai-rules.
    expect(names(aiRulesCaveats(tidewater), UNBLOCK_TITLE)).toBe(true);
    expect(names(snippet(tidewater, 'shopify').caveats, AI_RULES_TITLE)).toBe(
      false,
    );
    // An opt-out alone is enough.
    const optOutOnly = makeFixContext({
      robots: { blockedTraining: ['GPTBot'], policiesBlocked: true },
    });
    expect(names(snippet(optOutOnly, 'shopify').caveats, AI_RULES_TITLE)).toBe(
      true,
    );
  });

  it('lets crawlers read the policy pages the tidewater product page links to', () => {
    const robotsTxt = readFileSync(
      'fixtures/sites/tidewater/public/robots.txt',
      'utf8',
    );
    const after = assertRobotsTxt(
      renderLiquid(snippet(tidewater, 'shopify').code, {
        robots: robotsDrops(robotsTxt),
      }),
    );

    for (const path of [
      '/policies/shipping-policy',
      '/policies/refund-policy',
    ]) {
      expect(isAllowed(after, '*', path).allowed, path).toBe(true);
    }
  });
});

describe('the instructions', () => {
  it.each(['html', 'wordpress', 'webflow', 'nextjs'] as const)(
    'show `Disallow: /policies/` as an example in a code span (%s)',
    (platform) => {
      const { kind, code } = snippet(tidewater, platform);

      expect(kind).toBe('instructions');
      expect(code).toContain('`Disallow: /policies/`');
    },
  );
});
