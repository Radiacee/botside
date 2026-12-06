import { describe, expect, it } from 'vitest';
import { CHALLENGE_VENDORS } from '@/lib/detect/challenge';
import { PLATFORMS, type Platform } from '@/lib/ids';
import type { FixContext } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { assertInstructions } from '@/test/helpers/snippet-parsers';
import { fix } from './bot-challenge';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'hostile', 'guarded']);
});

function text(platform: Platform, ctx: FixContext): string {
  const snippet = fix.generate(ctx).snippets[platform];
  if (snippet === undefined) throw new Error(`No ${platform} snippet`);
  return snippet.code;
}

const CONTEXTS: [string, FixContext][] = [
  ['default', makeFixContext()],
  ['guarded', FIXTURE_CONTEXTS.guarded],
  ['all-hostile', hostileContext()],
];

describe.each(CONTEXTS)('in the %s context', (_name, ctx) => {
  it('gives every platform 2 to 7 steps, not all the same', () => {
    const texts = PLATFORMS.map((platform) => text(platform, ctx));
    for (const one of texts) {
      const { steps } = assertInstructions(one);
      expect(steps).toBeGreaterThanOrEqual(2);
      expect(steps).toBeLessThanOrEqual(7);
    }
    expect(new Set(texts).size).toBeGreaterThan(1);
  });

  it('says that Botside is unverified and verified crawlers may be treated differently', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, ctx);
      expect(one, platform).toContain('Botside is an unverified client');
      expect(one, platform).toContain(
        'verified crawlers may be treated differently',
      );
      expect(one, platform).toContain('do not switch the protection off');
    }
  });
});

describe('the vendor', () => {
  it('is named for guarded, which Cloudflare challenged', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, FIXTURE_CONTEXTS.guarded), platform).toContain(
        "In Cloudflare's dashboard",
      );
    }
  });

  it('is not named when the scan named none, or a name Botside does not know', () => {
    for (const [, ctx] of [CONTEXTS[0], CONTEXTS[2]]) {
      for (const platform of PLATFORMS) {
        const one = text(platform, ctx);
        for (const vendor of CHALLENGE_VENDORS) {
          expect(one, `${platform}: ${vendor}`).not.toContain(vendor);
        }
      }
    }
  });
});
