import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { SAMPLE_SLUGS } from '@/lib/pages';
import { repoPath } from '@/test/helpers/repo';
import { HERO, SAMPLES } from './registry';

describe('SAMPLES', () => {
  it('has one entry per sample slug, each audited at its fixture site entry page', () => {
    expect(Object.keys(SAMPLES)).toEqual([...SAMPLE_SLUGS]);
    for (const slug of SAMPLE_SLUGS) {
      const entry = SAMPLES[slug];
      const site = FIXTURE_SITES.find((s) => s.slug === entry.fixture);
      expect(entry.slug).toBe(slug);
      expect(entry.url, slug).toBe(`${site?.publicOrigin}${site?.entryPath}`);
    }
  });

  it('names a hero product and price that the lumen product page holds', async () => {
    expect(SAMPLES[HERO.slug].fixture).toBe('lumen');
    const html = await readFile(
      repoPath(
        'fixtures/sites/lumen/public/products/amber-glow-candle/index.html',
      ),
      'utf8',
    );
    expect(html).toContain(HERO.productName);
    expect(HERO.price.replace(/[^\d.]/g, '')).toBe('34.00');
    expect(html).toContain('34.00');
  });
});
