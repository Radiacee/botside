import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { contentSignalsFor, isAllowed, parseRobots } from '@/lib/parse/robots';
import type { FixContext } from '@/lib/types';
import { FIXTURE_CONTEXTS, makeFixContext } from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { renderLiquid, robotsDrops } from '@/test/helpers/liquid-render';
import { liquidApiProblems } from '@/test/helpers/platform-apis';
import {
  assertInstructions,
  assertLiquid,
  assertNextTypes,
} from '@/test/helpers/snippet-parsers';
import { fix } from './content-signals';
import { SAVE_AND_COMPARE, SHOPIFY_ROBOTS_CAVEATS } from './shopify-robots';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'hostile', 'lumen', 'tidewater']);
});

const OPT_OUT = 'matches the training opt-out your robots.txt already has';

function text(platform: Platform, ctx: FixContext): string {
  const snippet = fix.generate(ctx).snippets[platform];
  if (snippet === undefined) throw new Error(`No ${platform} snippet`);
  return snippet.code;
}

function blocks(platform: Platform, ctx: FixContext) {
  return assertInstructions(text(platform, ctx)).blocks;
}

describe.each([
  ['default', makeFixContext()],
  ['lumen', FIXTURE_CONTEXTS.lumen],
  ['tidewater', FIXTURE_CONTEXTS.tidewater],
])('in the %s context', (_name, ctx) => {
  it('gives every platform 2 to 7 steps, not all the same', () => {
    const texts = PLATFORMS.map((platform) => text(platform, ctx));
    for (const one of texts) {
      const { steps } = assertInstructions(one);
      expect(steps).toBeGreaterThanOrEqual(2);
      expect(steps).toBeLessThanOrEqual(7);
    }
    expect(new Set(texts).size).toBeGreaterThan(1);
  });

  it('shows a * group whose signals say yes to search and AI input and no to training', () => {
    for (const platform of PLATFORMS) {
      const txt = blocks(platform, ctx).filter(({ lang }) => lang === 'txt');
      expect(txt, platform).toHaveLength(1);
      expect(contentSignalsFor(parseRobots(txt[0].code), '*')).toEqual({
        search: 'yes',
        'ai-input': 'yes',
        'ai-train': 'no',
      });
    }
  });

  it('says on every platform that the line blocks nothing', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, ctx), platform).toContain(
        platform === 'shopify'
          ? 'The line states a preference and blocks nothing'
          : 'It states a preference and blocks nothing',
      );
    }
  });
});

describe('the existing training opt-out', () => {
  it('is mentioned for lumen, which blocks training crawlers', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, FIXTURE_CONTEXTS.lumen), platform).toContain(
        OPT_OUT,
      );
    }
  });

  it('is not mentioned for tidewater, which has none', () => {
    for (const platform of PLATFORMS) {
      expect(
        text(platform, FIXTURE_CONTEXTS.tidewater),
        platform,
      ).not.toContain('opt-out');
    }
  });
});

describe('the Shopify instructions', () => {
  function liquidBlock(): string {
    const liquid = blocks('shopify', makeFixContext()).filter(
      ({ lang }) => lang === 'liquid',
    );
    expect(liquid).toHaveLength(1);
    return liquid[0].code;
  }

  it('add the line inside the default groups loop, with listed Liquid only', () => {
    const code = liquidBlock();
    expect(liquidApiProblems(assertLiquid(code))).toEqual([]);
    expect(code).toContain('{% for group in robots.default_groups %}');
    const lines = code.split('\n');
    const at = lines.indexOf("  {%- if group.user_agent.value == '*' -%}");
    // The endif keeps the newline after the line: no left strip, no indentation.
    expect(lines.slice(at, at + 3)).toEqual([
      "  {%- if group.user_agent.value == '*' -%}",
      "    {{ 'Content-Signal: search=yes, ai-input=yes, ai-train=no' }}",
      '{% endif -%}',
    ]);
    expect(at).toBeGreaterThan(lines.indexOf('  {%- endfor -%}'));
  });

  it.each([
    [
      'with a sitemap',
      'User-agent: *\nDisallow: /cart\nSitemap: https://s.example/sitemap.xml\n\nUser-agent: Nutch\nDisallow: /\n',
    ],
    [
      'without a sitemap',
      'User-agent: *\nDisallow: /cart\n\nUser-agent: Nutch\nDisallow: /\n',
    ],
  ])(
    'renders the signal on its own line in the * group, %s',
    (_name, input) => {
      const out = parseRobots(
        renderLiquid(liquidBlock(), { robots: robotsDrops(input) }),
      );
      expect(contentSignalsFor(out, '*')).toEqual({
        search: 'yes',
        'ai-input': 'yes',
        'ai-train': 'no',
      });
      expect(out.sitemaps).toEqual(parseRobots(input).sitemaps);
      expect(isAllowed(out, '*', '/').allowed).toBe(true);
      expect(isAllowed(out, '*', '/cart').allowed).toBe(false);
    },
  );

  it('ask to keep the endif at the start of its line', () => {
    expect(text('shopify', makeFixContext())).toContain(
      'Keep its `{% endif -%}` at the start of a line',
    );
  });

  it('ask for a copy of the current file to compare', () => {
    expect(text('shopify', makeFixContext())).toContain(
      "Save a copy of your current /robots.txt first, and compare it with the new file after you publish. Shopify says a custom template's output does not always match the file it generates itself.",
    );
  });

  it('ask for it in the words of the robots template caveat', () => {
    expect(SAVE_AND_COMPARE).toBe(SHOPIFY_ROBOTS_CAVEATS[0]);
    expect(text('shopify', makeFixContext())).toContain(SAVE_AND_COMPARE);
  });
});

it('tells Next.js where the line goes in app/robots.ts', () => {
  expect(text('nextjs', makeFixContext())).toContain(
    "`other: { 'Content-Signal': 'search=yes, ai-input=yes, ai-train=no' }`",
  );
});

it('gives a Content-Signal value that type-checks in app/robots.ts', () => {
  const value = /'Content-Signal': '([^']+)'/.exec(
    text('nextjs', makeFixContext()),
  )?.[1];
  expect(value).toBe('search=yes, ai-input=yes, ai-train=no');
  const robots = [
    "import type { MetadataRoute } from 'next';",
    '',
    'export default function robots(): MetadataRoute.Robots {',
    '  return {',
    `    rules: [{ userAgent: '*', allow: '/', other: { 'Content-Signal': '${value}' } }],`,
    '  };',
    '}',
    '',
  ].join('\n');
  expect(() => assertNextTypes(robots, 'app/robots.ts')).not.toThrow();
});
