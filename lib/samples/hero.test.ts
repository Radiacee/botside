import { describe, expect, it } from 'vitest';
import { samplePath } from '@/lib/pages';
import { buildSample } from './build';
import { heroDemoFrom, teaserFrom } from './hero';
import { HERO, SAMPLES } from './registry';

describe('heroDemoFrom', () => {
  it('shows the start of what a crawler reads, and the facts as the report states them', async () => {
    const data = await buildSample('shopify-store');
    const hero = heroDemoFrom(data);
    expect(hero.excerpt.length).toBeLessThanOrEqual(420);
    expect(hero.excerpt.endsWith('…')).toBe(true);
    expect(
      data.report.botView.excerpt.startsWith(hero.excerpt.slice(0, -1)),
    ).toBe(true);
    expect(hero.excerpt).toContain(HERO.productName);
    expect(hero.excerpt).not.toContain('34.00');
    expect(hero.chips).toEqual([
      { label: 'Product name', state: 'found', text: 'found' },
      { label: 'Price', state: 'jsonld-only', text: 'only in structured data' },
      { label: 'Availability', state: 'found', text: 'found' },
      { label: 'Description', state: 'found', text: 'found' },
      { label: 'Reviews', state: 'not-in-html', text: 'not in the HTML' },
    ]);
    expect(hero).toMatchObject({
      brand: 'Lumen Candle Co.',
      host: 'lumen-candle.example',
      path: '/products/amber-glow-candle',
      productName: HERO.productName,
      price: HERO.price,
      sampleHref: samplePath('shopify-store'),
    });
  });
});

describe('teaserFrom', () => {
  it('counts the checks to fix from the report', async () => {
    const findings = await Promise.all(
      (['shopify-store', 'webflow-site', 'wordpress-store'] as const).map(
        async (slug) => teaserFrom(SAMPLES[slug], await buildSample(slug)),
      ),
    );
    expect(findings).toEqual([
      {
        slug: 'shopify-store',
        title: 'A Shopify product page',
        brand: 'Lumen Candle Co.',
        platformName: 'Shopify',
        finding: '4 checks to fix',
        href: '/report/sample/shopify-store',
      },
      {
        slug: 'webflow-site',
        title: 'A Webflow business site',
        brand: 'Northlight Studio',
        platformName: 'Webflow',
        finding: '1 check to fix',
        href: '/report/sample/webflow-site',
      },
      {
        slug: 'wordpress-store',
        title: 'A WordPress and WooCommerce product page',
        brand: 'Fernhill Botanics',
        platformName: 'WordPress',
        finding: 'Nothing to fix in the scored checks',
        href: '/report/sample/wordpress-store',
      },
    ]);
  });
});
