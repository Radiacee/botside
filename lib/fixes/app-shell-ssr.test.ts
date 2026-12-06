import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@/lib/ids';
import type { FixContext } from '@/lib/types';
import { FIXTURE_CONTEXTS, makeFixContext } from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { assertInstructions } from '@/test/helpers/snippet-parsers';
import { fix } from './app-shell-ssr';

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

  it('confirms first, renders on the server, and compares the word count', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, ctx);
      expect(one, platform).toMatch(/^1\. Confirm it:/);
      expect(one, platform).toContain('first HTML response');
      expect(one, platform).toContain('Keep JavaScript for interaction');
      expect(one, platform).toContain('word count');
    }
  });
});

it('sends Next.js to Server Components', () => {
  expect(text('nextjs', makeFixContext())).toContain('Server Components');
});
