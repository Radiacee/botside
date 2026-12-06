import { describe, expect, it } from 'vitest';
import { PLATFORM_MANAGED } from '@/lib/data/platform-managed';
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
import { fix } from './sitemap';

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
  ['all-hostile', hostileContext()],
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
});

describe('the Sitemap line', () => {
  it("names loopcart's origin", () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, FIXTURE_CONTEXTS.loopcart), platform).toContain(
        '`Sitemap: https://loopcart-app.example/sitemap.xml`',
      );
    }
  });

  it('names the placeholder origin for a hostile host', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, hostileContext()), platform).toContain(
        '`Sitemap: https://your-site.example/sitemap.xml`',
      );
    }
  });
});

describe('the platform steps', () => {
  it('say that Shopify generates the sitemap, and that a custom template keeps the loop', () => {
    const shopify = text('shopify', makeFixContext());
    expect(shopify).toContain('Shopify generates the store sitemap.');
    expect(shopify).toContain('`templates/robots.txt.liquid`');
  });

  it("start on Shopify with the platform's own sitemap note", () => {
    const note = PLATFORM_MANAGED.shopify.find(
      ({ checkId }) => checkId === 'reach.sitemap',
    )?.note;
    expect(note).toBeTruthy();
    expect(
      text('shopify', makeFixContext()).startsWith(`1. ${note} It is at`),
    ).toBe(true);
  });

  it('name the WordPress sitemap and the Next.js file convention', () => {
    expect(text('wordpress', makeFixContext())).toContain('`/wp-sitemap.xml`');
    expect(text('nextjs', makeFixContext())).toContain('`app/sitemap.ts`');
    expect(text('nextjs', makeFixContext())).toContain(
      '`node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/sitemap.md`',
    );
  });

  it('ask every platform for a last-modified date', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, makeFixContext()), platform).toContain(
        'last-modified date',
      );
    }
  });
});
