import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@/lib/ids';
import type { FixContext } from '@/lib/types';
import { FIXTURE_CONTEXTS, makeFixContext } from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { assertInstructions } from '@/test/helpers/snippet-parsers';
import { fix } from './semantic-html';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'hostile', 'loopcart']);
});

function text(platform: Platform, ctx: FixContext): string {
  const snippet = fix.generate(ctx).snippets[platform];
  if (snippet === undefined) throw new Error(`No ${platform} snippet`);
  return snippet.code;
}

describe.each([
  ['default', makeFixContext()],
  ['loopcart', FIXTURE_CONTEXTS.loopcart],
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

  it('covers the heading, the main landmark, the language, image text and labels', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, ctx);
      for (const word of ['`h1`', '`main`', '`lang`', '`alt`', 'label']) {
        expect(one, `${platform}: ${word}`).toContain(word);
      }
    }
  });
});

it('says where the templates live', () => {
  expect(text('shopify', makeFixContext())).toContain('theme');
  expect(text('wordpress', makeFixContext())).toContain('theme');
  expect(text('webflow', makeFixContext())).toContain('Designer');
  expect(text('nextjs', makeFixContext())).toContain('layouts and pages');
});
