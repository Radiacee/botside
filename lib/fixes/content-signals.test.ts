import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { contentSignalsFor, parseRobots } from '@/lib/parse/robots';
import type { FixContext } from '@/lib/types';
import { FIXTURE_CONTEXTS, makeFixContext } from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { liquidApiProblems } from '@/test/helpers/platform-apis';
import {
  assertInstructions,
  assertLiquid,
} from '@/test/helpers/snippet-parsers';
import { fix } from './content-signals';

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
        'It states a preference and blocks nothing',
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
  it('add the line inside the default groups loop, with listed Liquid only', () => {
    const liquid = blocks('shopify', makeFixContext()).filter(
      ({ lang }) => lang === 'liquid',
    );
    expect(liquid).toHaveLength(1);
    const { code } = liquid[0];
    expect(liquidApiProblems(assertLiquid(code))).toEqual([]);
    expect(code).toContain('{% for group in robots.default_groups %}');
    const lines = code.split('\n').map((line) => line.trim());
    const at = lines.indexOf("{%- if group.user_agent.value == '*' -%}");
    expect(lines.slice(at, at + 3)).toEqual([
      "{%- if group.user_agent.value == '*' -%}",
      "{{ 'Content-Signal: search=yes, ai-input=yes, ai-train=no' }}",
      '{%- endif -%}',
    ]);
    expect(at).toBeGreaterThan(lines.indexOf('{%- endfor -%}'));
  });

  it('ask for a copy of the current file to compare', () => {
    expect(text('shopify', makeFixContext())).toContain(
      "Save a copy of your current /robots.txt first, and compare it with the new file after you publish. Shopify says a custom template's output does not always match the file it generates itself.",
    );
  });
});

it('tells Next.js where the line goes in app/robots.ts', () => {
  expect(text('nextjs', makeFixContext())).toContain(
    "`other: { 'Content-Signal': 'search=yes, ai-input=yes, ai-train=no' }`",
  );
});
