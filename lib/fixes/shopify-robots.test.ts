import { readFileSync } from 'node:fs';
import robotsParser from 'robots-parser';
import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { isAllowed, parseRobots } from '@/lib/parse/robots';
import type { RobotsFile } from '@/lib/types';
import { renderLiquid, robotsDrops } from '@/test/helpers/liquid-render';
import { liquidApiProblems } from '@/test/helpers/platform-apis';
import { assertLiquid, assertRobotsTxt } from '@/test/helpers/snippet-parsers';
import { PLACEHOLDER_ORIGIN } from './escape';
import { baselineRobotsTxt, optOutGroup } from './robots-txt';
import { shopifyRobotsTemplate } from './shopify-robots';
import { TRAINING_TOKENS } from './vocabulary';

const TIDEWATER = readFileSync(
  'fixtures/sites/tidewater/public/robots.txt',
  'utf8',
);
const BEFORE = parseRobots(TIDEWATER);

const AGENTS = [
  '*',
  'Googlebot',
  'adsbot-google',
  'Nutch',
  'OAI-SearchBot',
  'GPTBot',
];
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
const POLICY_PATHS = [
  '/policies/shipping-policy',
  '/policies/refund-policy',
  '/en-ca/policies/refund-policy',
];
const OPT_OUT = ['GPTBot', 'ClaudeBot'];

type TemplateInput = Parameters<typeof shopifyRobotsTemplate>[0];
const VARIANTS: TemplateInput[] = [
  { unblockPolicies: false, optOut: [] },
  { unblockPolicies: true, optOut: [] },
  { unblockPolicies: false, optOut: OPT_OUT },
  { unblockPolicies: true, optOut: OPT_OUT },
];

// The template rendered with Shopify's default groups for the tidewater robots.txt (D1).
function renderedText(input: TemplateInput): string {
  return renderLiquid(shopifyRobotsTemplate(input), {
    robots: robotsDrops(TIDEWATER),
  });
}

function rendered(input: TemplateInput): RobotsFile {
  return assertRobotsTxt(renderedText(input));
}

function allowed(file: RobotsFile, agent: string, path: string): boolean {
  return isAllowed(file, agent, path).allowed;
}

// Tidewater's verdict, with the policy pages open to every crawler that follows `*`.
function policiesOpen(agent: string, path: string): boolean {
  const before = isAllowed(BEFORE, agent, path);
  return (
    (POLICY_PATHS.includes(path) && before.group === '*') || before.allowed
  );
}

describe('shopifyRobotsTemplate', () => {
  it("prints D1's loop without the policies rule, then the training opt-out", () => {
    expect(shopifyRobotsTemplate({ unblockPolicies: true, optOut: OPT_OUT }))
      .toBe(`{%- comment -%}
  Shopify's default robots.txt rules, without the rule that blocks policy pages.
  Custom rules go below the loop.
{%- endcomment -%}
{% for group in robots.default_groups %}
  {{- group.user_agent }}

  {%- for rule in group.rules -%}
    {%- assign skip_rule = false -%}
    {%- if rule.directive == 'Disallow' -%}
      {%- if rule.value == '/policies/' or rule.value == '/*/policies/' -%}
        {%- assign skip_rule = true -%}
      {%- endif -%}
    {%- endif -%}
    {%- unless skip_rule -%}
      {{ rule }}
    {%- endunless -%}
  {%- endfor -%}

  {%- if group.sitemap != blank -%}
    {{ group.sitemap }}
  {%- endif -%}
{% endfor %}

# AI training opt-out. It does not affect AI search.
User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /
`);
  });

  it("prints D1's plain loop, then an optional opt-out in a Liquid comment", () => {
    expect(shopifyRobotsTemplate({ unblockPolicies: false, optOut: [] }))
      .toBe(`{%- comment -%}
  Shopify's default robots.txt rules.
  Custom rules go below the loop.
{%- endcomment -%}
{% for group in robots.default_groups %}
  {{- group.user_agent }}

  {%- for rule in group.rules -%}
    {{ rule }}
  {%- endfor -%}

  {%- if group.sitemap != blank -%}
    {{ group.sitemap }}
  {%- endif -%}
{% endfor %}

{%- comment -%}
  Optional: to opt out of AI model training, move the lines below out of this comment.
  It does not affect AI search.

User-agent: GPTBot
User-agent: ClaudeBot
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: meta-externalagent
User-agent: Amazonbot
User-agent: CCBot
Disallow: /
{%- endcomment -%}
`);
  });

  it('parses strictly and uses only listed Shopify names, in every variant', () => {
    for (const input of VARIANTS) {
      expect(
        liquidApiProblems(assertLiquid(shopifyRobotsTemplate(input))),
      ).toEqual([]);
    }
  });

  it('keeps every default rule and the sitemap', () => {
    const after = rendered({ unblockPolicies: false, optOut: [] });

    for (const agent of AGENTS) {
      for (const path of PATHS) {
        expect(allowed(after, agent, path), `${agent} at ${path}`).toBe(
          allowed(BEFORE, agent, path),
        );
      }
    }
    expect(after.sitemaps).toEqual(BEFORE.sitemaps);
  });

  it('opens the policy pages to the * group and keeps every other rule', () => {
    const after = rendered({ unblockPolicies: true, optOut: [] });

    for (const path of POLICY_PATHS) {
      expect(allowed(BEFORE, '*', path), path).toBe(false);
      expect(allowed(after, '*', path), path).toBe(true);
    }
    for (const agent of AGENTS) {
      for (const path of PATHS) {
        expect(allowed(after, agent, path), `${agent} at ${path}`).toBe(
          policiesOpen(agent, path),
        );
      }
    }
    expect(after.sitemaps).toEqual(BEFORE.sitemaps);
  });

  it('adds the opt-out group and leaves every other AI crawler the verdict of *', () => {
    const after = rendered({ unblockPolicies: true, optOut: OPT_OUT });

    for (const path of POLICY_PATHS) {
      expect(allowed(after, '*', path), path).toBe(true);
    }
    for (const agent of AGENTS.filter((one) => !OPT_OUT.includes(one))) {
      for (const path of PATHS) {
        expect(allowed(after, agent, path), `${agent} at ${path}`).toBe(
          policiesOpen(agent, path),
        );
      }
    }
    for (const agent of OPT_OUT) {
      expect(allowed(after, agent, '/'), agent).toBe(false);
      expect(allowed(after, agent, '/products/x'), agent).toBe(false);
    }
    for (const agent of [
      'CCBot',
      'OAI-SearchBot',
      'PerplexityBot',
      'ChatGPT-User',
    ]) {
      for (const path of PATHS) {
        expect(allowed(after, agent, path), `${agent} at ${path}`).toBe(
          allowed(after, '*', path),
        );
      }
    }
  });

  it('opts out exactly the training tokens once the lines leave the comment', () => {
    const template = shopifyRobotsTemplate({
      unblockPolicies: false,
      optOut: [],
    });
    const group = optOutGroup(TRAINING_TOKENS);
    const moved = template.replace(
      `\n${group}{%- endcomment -%}\n`,
      `\n{%- endcomment -%}\n${group}`,
    );
    expect(moved).not.toBe(template);

    const after = assertRobotsTxt(
      renderLiquid(moved, { robots: robotsDrops(TIDEWATER) }),
    );

    expect(
      AI_BOTS.filter((bot) => !allowed(after, bot.token, '/')).map(
        (bot) => bot.token,
      ),
    ).toEqual(TRAINING_TOKENS);
  });
});

// Review Focus 2: no group names an AI search crawler or assistant, so each one gets the
// verdict of `*` (of no group at all, when the file has no `*` group) on every path. Both
// parsers read the same text: Botside's names the group that applies, and robots-parser
// gives the verdict and the line of the rule that decides it. The line catches a named
// group whose verdicts happen to match those of `*`.
describe('Review Focus 2', () => {
  const crawlers = AI_BOTS.filter(
    (bot) => bot.class === 'search' || bot.class === 'user',
  );
  const expectStarVerdicts = (text: string) => {
    const file = assertRobotsTxt(text);
    const reference = robotsParser(`${PLACEHOLDER_ORIGIN}/robots.txt`, text);
    const star = file.groups.some((group) => group.userAgents.includes('*'))
      ? '*'
      : null;
    for (const path of PATHS) {
      const url = `${PLACEHOLDER_ORIGIN}${path}`;
      const starVerdict = reference.isAllowed(url, '*');
      const starLine = reference.getMatchingLineNumber(url, '*');
      expect(starVerdict, path).toBeTypeOf('boolean');
      for (const bot of crawlers) {
        const where = `${bot.token} at ${path}`;
        const botside = isAllowed(file, bot.token, path);
        expect(botside.group, where).toBe(star);
        expect(botside.allowed, where).toBe(allowed(file, '*', path));
        expect(reference.isAllowed(url, bot.token), where).toBe(starVerdict);
        expect(reference.getMatchingLineNumber(url, bot.token), where).toBe(
          starLine,
        );
      }
    }
  };

  it('holds for every rendered template', () => {
    for (const input of VARIANTS) expectStarVerdicts(renderedText(input));
  });

  it('holds for every baselineRobotsTxt variant', () => {
    for (const optOut of [[], OPT_OUT, TRAINING_TOKENS]) {
      for (const sitemap of ['https://tidewater.example/sitemap.xml', null]) {
        expectStarVerdicts(baselineRobotsTxt({ optOut, sitemap }));
      }
    }
  });
});
