import { Engine } from 'php-parser';
import robotsParser from 'robots-parser';
import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { isAllowed } from '@/lib/parse/robots';
import type { FixContext, Snippet } from '@/lib/types';
import {
  CONTRACT_CONTEXTS,
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { makeFixContext } from '@/test/helpers/fix-context';
import {
  assertInstructions,
  assertNextTypes,
  assertPhp,
  assertRobotsTxt,
  evaluateTs,
  runPhp,
} from '@/test/helpers/snippet-parsers';
import { PLACEHOLDER_ORIGIN, safeUrl } from './escape';
import { fix } from './robots-ai-rules';
import { baselineRobotsTxt, optOutGroup } from './robots-txt';
import { shopifyRobotsTemplate } from './shopify-robots';
import { TRAINING_TOKENS, trainingOptOut } from './vocabulary';

const NO_PHP = runPhp('<?php' + '\n', '1') === null;
const { default: healthy, lumen, closed, hostile } = CONTRACT_CONTEXTS;
const CONTEXT_NAMES = Object.keys(CONTRACT_CONTEXTS);
const SAMPLE_NAMES = ['default', 'lumen', 'closed', 'hostile'];

// Step 1's paths, for Review Focus 2.
const PATHS = [
  '/',
  '/cart',
  '/checkout',
  '/admin',
  '/search',
  '/products/x',
  '/policies/shipping-policy',
  '/en-ca/policies/refund-policy',
  '/collections/all?sort_by=price',
];

function snippet(ctx: FixContext, platform: Platform): Snippet {
  const found = fix.generate(ctx).snippets[platform];
  if (found === undefined) throw new Error(`no ${platform} snippet`);
  return found;
}

// The AI_BOTS tokens that a text names, each as a whole token.
function crawlersIn(text: string): string[] {
  return AI_BOTS.map((bot) => bot.token).filter((token) =>
    new RegExp(`(?<![\\w-])${token}(?![\\w-])`).test(text),
  );
}

// Instructions without their fenced blocks.
function steps(markdown: string): string {
  return markdown.split('```')[0];
}

const CRAWLERS = AI_BOTS.filter(
  (bot) => bot.class === 'search' || bot.class === 'user',
);

// Review Focus 2, as in Step 1: no group names an AI search crawler or assistant, so each one
// gets the verdict of `*` on every path. Both parsers read the same text: Botside's names the
// group that applies, and robots-parser gives the verdict and the line of the rule that
// decides it. The line catches a named group whose verdicts happen to match those of `*`.
function expectStarVerdicts(
  text: string,
  paths: readonly string[] = PATHS,
): void {
  const file = assertRobotsTxt(text);
  const reference = robotsParser(`${PLACEHOLDER_ORIGIN}/robots.txt`, text);
  for (const path of paths) {
    const url = `${PLACEHOLDER_ORIGIN}${path}`;
    const starVerdict = reference.isAllowed(url, '*');
    const starLine = reference.getMatchingLineNumber(url, '*');
    expect(starVerdict, path).toBeTypeOf('boolean');
    for (const bot of CRAWLERS) {
      const where = `${bot.token} at ${path}`;
      const botside = isAllowed(file, bot.token, path);
      expect(botside.group, where).toBe('*');
      expect(botside.allowed, where).toBe(isAllowed(file, '*', path).allowed);
      expect(reference.isAllowed(url, bot.token), where).toBe(starVerdict);
      expect(reference.getMatchingLineNumber(url, bot.token), where).toBe(
        starLine,
      );
    }
  }
}

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, SAMPLE_NAMES);
});

describe('the robots.txt file', () => {
  it.each(CONTEXT_NAMES)(
    'is the baseline file with the opt-out and sitemap of %s',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];

      expect(snippet(ctx, 'html').code).toBe(
        baselineRobotsTxt({
          optOut: trainingOptOut(ctx),
          sitemap: safeUrl(ctx.sitemapUrl),
        }),
      );
    },
  );

  it("keeps lumen's opt-out and sitemap and lets PerplexityBot in", () => {
    const file = assertRobotsTxt(snippet(lumen, 'html').code);

    expect(isAllowed(file, 'GPTBot', '/').allowed).toBe(false);
    expect(isAllowed(file, 'ClaudeBot', '/').allowed).toBe(false);
    expect(isAllowed(file, 'PerplexityBot', '/').allowed).toBe(true);
    expect(file.sitemaps).toEqual(['https://lumen-candle.example/sitemap.xml']);
  });

  it('lets every AI crawler into a closed site, which is no training opt-out', () => {
    const { code } = snippet(closed, 'html');
    const file = assertRobotsTxt(code);

    for (const bot of AI_BOTS) {
      expect(isAllowed(file, bot.token, '/').allowed, bot.token).toBe(true);
    }
    expect(code).not.toMatch(/^Sitemap:/m);
  });

  const LINE_BREAKS: [string, string][] = [
    ['CR LF', '\r\n'],
    ['a lone LF', '\n'],
    ['U+2028', String.fromCodePoint(0x2028)],
    ['U+0085', String.fromCodePoint(0x85)],
  ];
  const LINE_END = new RegExp(
    `\r\n|[\r\n${String.fromCodePoint(0x85, 0x2028, 0x2029)}]`,
  );

  it.each(LINE_BREAKS)(
    'S4: adds no line for a sitemap URL with %s and a rule',
    (_, lineBreak) => {
      const plain = snippet(healthy, 'html').code;
      const ctx = makeFixContext({
        sitemapUrl: `https://healthy.example/sitemap.xml${lineBreak}Disallow: /`,
      });
      const { code } = snippet(ctx, 'html');

      expect(code.split(LINE_END)).toHaveLength(plain.split(LINE_END).length);
      expect(isAllowed(assertRobotsTxt(code), '*', '/').allowed).toBe(true);
    },
  );
});

describe('the Shopify template', () => {
  it.each(CONTEXT_NAMES)(
    'keeps the policies rule as %s has it and carries its opt-out',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];

      expect(snippet(ctx, 'shopify').code).toBe(
        shopifyRobotsTemplate({
          unblockPolicies: ctx.robots.policiesBlocked,
          optOut: trainingOptOut(ctx),
        }),
      );
    },
  );

  it('asks first to save the current file and compare it after publishing', () => {
    const [first] = snippet(lumen, 'shopify').caveats;

    expect(first).toContain('Save a copy of your current /robots.txt');
    expect(first).toContain('compare');
  });
});

// The strings of each array literal assigned to $training_bots, read from the php-parser tree.
function trainingBotsArrays(code: string): string[][] {
  const program: unknown = new Engine({
    parser: { suppressErrors: false },
  }).parseCode(code, 'botside-robots.php');
  const arrays: string[][] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const { kind, left, right } = node as {
      kind?: unknown;
      left?: { kind?: unknown; name?: unknown };
      right?: { kind?: unknown; items?: { value?: { value?: unknown } }[] };
    };
    if (
      kind === 'assign' &&
      left?.kind === 'variable' &&
      left.name === 'training_bots' &&
      right?.kind === 'array'
    ) {
      arrays.push((right.items ?? []).map((item) => String(item.value?.value)));
    }
    Object.values(node).forEach(visit);
  };
  visit(program);
  return arrays;
}

describe('the WordPress plugin', () => {
  // The robots.txt WordPress generates, as a PHP string.
  const GENERATED = '"User-agent: *\\nDisallow: /wp-admin/\\n"';

  it.each(SAMPLE_NAMES)(
    'filters robots_txt with the opt-out of %s in $training_bots',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];
      const { code, caveats } = snippet(ctx, 'wordpress');

      expect(assertPhp(code).hooks).toEqual(['robots_txt']);
      expect(trainingBotsArrays(code)).toEqual([trainingOptOut(ctx)]);
      expect(
        caveats.some((caveat) =>
          caveat.includes("robots.txt file in the site's root folder"),
        ),
      ).toBe(true);
    },
  );

  it.skipIf(NO_PHP)(
    "appends lumen's opt-out to the robots.txt WordPress generates",
    () => {
      const output = runPhp(
        snippet(lumen, 'wordpress').code,
        `botside_robots_txt( ${GENERATED}, true )`,
      );
      const file = assertRobotsTxt(output ?? '');

      expect(isAllowed(file, 'GPTBot', '/').allowed).toBe(false);
      expect(isAllowed(file, 'ClaudeBot', '/').allowed).toBe(false);
      expect(file.groups[0]).toEqual({
        userAgents: ['*'],
        rules: [{ type: 'disallow', path: '/wp-admin/' }],
        contentSignals: {},
      });
    },
  );

  // Review Focus 2 on the file the filter returns. /wp-admin/ is where the `*` group of the
  // generated file disallows, so it is tested beside Step 1's paths.
  it.skipIf(NO_PHP).each(SAMPLE_NAMES)(
    'gives every AI search crawler the verdict of * in the file it returns, for %s',
    (name) => {
      const output = runPhp(
        snippet(CONTRACT_CONTEXTS[name], 'wordpress').code,
        `botside_robots_txt( ${GENERATED}, true )`,
      );

      expectStarVerdicts(output ?? '', [...PATHS, '/wp-admin/']);
    },
  );

  it.skipIf(NO_PHP)(
    'returns the file unchanged for a site that discourages search engines, or without an opt-out',
    () => {
      const unchanged = 'User-agent: *\nDisallow: /wp-admin/\n';

      expect(
        runPhp(
          snippet(lumen, 'wordpress').code,
          `botside_robots_txt( ${GENERATED}, false )`,
        ),
      ).toBe(unchanged);
      for (const isPublic of ['true', 'false']) {
        expect(
          runPhp(
            snippet(healthy, 'wordpress').code,
            `botside_robots_txt( ${GENERATED}, ${isPublic} )`,
          ),
        ).toBe(unchanged);
      }
    },
  );
});

describe('the Webflow instructions', () => {
  it.each(SAMPLE_NAMES)(
    'end with the opt-out group, or an example of one, for %s',
    (name) => {
      const ctx = CONTRACT_CONTEXTS[name];
      const optOut = trainingOptOut(ctx);

      expect(assertInstructions(snippet(ctx, 'webflow').code).blocks).toEqual([
        {
          lang: 'txt',
          code: optOutGroup(optOut.length > 0 ? optOut : TRAINING_TOKENS),
        },
      ]);
    },
  );

  it('name the crawler lumen blocks, and no crawler for the default context', () => {
    expect(crawlersIn(steps(snippet(lumen, 'webflow').code))).toEqual([
      'PerplexityBot',
    ]);
    expect(crawlersIn(steps(snippet(healthy, 'webflow').code))).toEqual([]);
  });
});

interface NextRule {
  userAgent?: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
}
interface NextRobots {
  rules: NextRule | NextRule[];
  sitemap?: string | string[];
}

function nextRobots(ctx: FixContext): NextRobots {
  const exported = evaluateTs(snippet(ctx, 'nextjs').code) as {
    default: () => NextRobots;
  };
  return exported.default();
}

// The robots.txt that resolveRobots in the installed next writes for this object: one
// User-agent line per agent, then the Allow and Disallow lines, then the sitemaps.
function robotsTxtOf(robots: NextRobots): string {
  const list = (value: string | string[] | undefined) =>
    value === undefined ? [] : [value].flat();
  const groups = [robots.rules]
    .flat()
    .map((rule) =>
      [
        ...list(rule.userAgent ?? '*').map((agent) => `User-agent: ${agent}\n`),
        ...list(rule.allow).map((path) => `Allow: ${path}\n`),
        ...list(rule.disallow).map((path) => `Disallow: ${path}\n`),
      ].join(''),
    );
  const sitemaps = list(robots.sitemap).map((url) => `Sitemap: ${url}\n`);
  return [...groups, ...sitemaps].join('\n');
}

describe('app/robots.ts', () => {
  it.each(SAMPLE_NAMES)(
    'type-checks against the installed next for %s',
    (name) => {
      expect(() =>
        assertNextTypes(
          snippet(CONTRACT_CONTEXTS[name], 'nextjs').code,
          'app/robots.ts',
        ),
      ).not.toThrow();
    },
  );

  it.each(SAMPLE_NAMES)(
    'lets every crawler in with its first rule for %s',
    (name) => {
      expect([nextRobots(CONTRACT_CONTEXTS[name]).rules].flat()[0]).toEqual({
        userAgent: '*',
        allow: '/',
      });
    },
  );

  it("adds lumen's opt-out rule and its sitemap", () => {
    expect(nextRobots(lumen)).toEqual({
      rules: [
        { userAgent: '*', allow: '/' },
        { userAgent: ['GPTBot', 'ClaudeBot'], disallow: '/' },
      ],
      sitemap: 'https://lumen-candle.example/sitemap.xml',
    });
  });

  it('has one rule and no sitemap key for closed', () => {
    const robots = nextRobots(closed);

    expect(robots.rules).toEqual([{ userAgent: '*', allow: '/' }]);
    expect(Object.keys(robots)).toEqual(['rules']);
  });

  it.each(SAMPLE_NAMES)(
    'gives every AI search crawler the verdict of * once written out, for %s',
    (name) => {
      expectStarVerdicts(robotsTxtOf(nextRobots(CONTRACT_CONTEXTS[name])));
    },
  );
});

describe('every platform', () => {
  it.each(PLATFORMS)(
    'names the crawler lumen blocks, and none in a caveat for hostile (%s)',
    (platform) => {
      const { kind, code, caveats } = snippet(lumen, platform);
      const texts = kind === 'instructions' ? [code, ...caveats] : caveats;

      expect(texts.some((text) => text.includes('PerplexityBot'))).toBe(true);
      expect(snippet(hostile, platform).caveats.flatMap(crawlersIn)).toEqual(
        [],
      );
    },
  );
});

describe('the wording for blocked crawlers', () => {
  it('is singular when exactly one crawler is blocked (lumen)', () => {
    for (const platform of ['html', 'nextjs'] as const) {
      expect(snippet(lumen, platform).caveats, platform).toContain(
        'Your current file blocks PerplexityBot. Deleting that group is what lets it in; this file has none.',
      );
    }
    expect(snippet(lumen, 'webflow').code).toContain(
      '2. Delete the group that blocks PerplexityBot, and add no group that allows it by name: ',
    );
  });

  it('is plural when more than one crawler is blocked (closed)', () => {
    expect(snippet(closed, 'html').caveats.join('\n')).toContain(
      'Deleting those groups is what lets them in',
    );
    expect(snippet(closed, 'webflow').code).toContain(
      ', and add no group that allows them by name: ',
    );
  });
});
