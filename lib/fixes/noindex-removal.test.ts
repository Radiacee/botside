import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@/lib/ids';
import type { FixContext } from '@/lib/types';
import { FIXTURE_CONTEXTS, makeFixContext } from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { assertInstructions } from '@/test/helpers/snippet-parsers';
import { fix } from './noindex-removal';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, ['default', 'hostile', 'staging']);
});

const META_ONLY = makeFixContext({
  indexability: { metaNoindex: true, headerNoindex: false },
});
const HEADER_ONLY = makeFixContext({
  indexability: { metaNoindex: false, headerNoindex: true },
});
const META_TAG = '`<meta name="robots" content="noindex">`';

function text(platform: Platform, ctx: FixContext): string {
  const snippet = fix.generate(ctx).snippets[platform];
  if (snippet === undefined) throw new Error(`No ${platform} snippet`);
  return snippet.code;
}

describe.each([
  ['default', makeFixContext()],
  ['staging', FIXTURE_CONTEXTS.staging],
  ['meta only', META_ONLY],
  ['header only', HEADER_ONLY],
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

  it('ends by keeping the rule where it is meant and scanning again', () => {
    for (const platform of PLATFORMS) {
      expect(text(platform, ctx)).toContain(
        'Keep the rule on pages you mean to hide.',
      );
      expect(text(platform, ctx)).toContain('scan the page with Botside again');
    }
  });
});

describe('the rule the scan found', () => {
  it('is only the meta tag when only the meta tag says noindex', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, META_ONLY);
      expect(one, platform).toContain(META_TAG);
      expect(one, platform).not.toContain('X-Robots-Tag');
    }
  });

  it('is only the header when only the header says noindex', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, HEADER_ONLY);
      expect(one, platform).toContain('`X-Robots-Tag: noindex`');
      expect(one, platform).not.toMatch(/meta/i);
    }
  });

  it('is both for staging, which has both', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, FIXTURE_CONTEXTS.staging);
      expect(one, platform).toContain(META_TAG);
      expect(one, platform).toContain('`X-Robots-Tag: noindex`');
      expect(one, platform).not.toContain('either of two places');
    }
  });

  it('is either or both, as alternatives, when the scan named neither', () => {
    for (const platform of PLATFORMS) {
      const one = text(platform, makeFixContext());
      expect(one, platform).toContain('either of two places');
      expect(one, platform).toContain(`If the page's head has ${META_TAG}`);
      expect(one, platform).toContain('If the server sends');
    }
  });
});

describe('the platform steps', () => {
  const ctx = FIXTURE_CONTEXTS.staging;

  it('send Shopify to layout/theme.liquid', () => {
    expect(text('shopify', ctx)).toContain('`layout/theme.liquid`');
  });

  it('send WordPress to the reading setting, and to the SEO plugin when there is one', () => {
    expect(text('wordpress', ctx)).toContain(
      'Discourage search engines from indexing this site',
    );
    expect(text('wordpress', ctx)).not.toContain('SEO plugin');
    expect(
      text('wordpress', makeFixContext({ ...ctx, seoPlugin: 'yoast' })),
    ).toContain('SEO plugin');
  });

  it('send Next.js to the metadata export and next.config.ts', () => {
    expect(text('nextjs', ctx)).toContain('`metadata`');
    expect(text('nextjs', ctx)).toContain('`next.config.ts`');
    expect(text('nextjs', META_ONLY)).not.toContain('next.config.ts');
  });
});
