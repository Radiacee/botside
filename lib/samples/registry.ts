import type { SampleSlug } from '../pages';

/** The clock every sample is audited at, so that a sample is the same on every build. */
export const SAMPLE_CLOCK = '2026-12-06T10:00:00.000Z';

/** A sample report: the fixture site it is built from, the URL audited and its copy. */
export interface SampleEntry {
  slug: SampleSlug;
  fixture: 'lumen' | 'northlight' | 'fernhill';
  url: string;
  brand: string;
  title: string;
  blurb: string;
}

export const SAMPLES: Readonly<Record<SampleSlug, SampleEntry>> = {
  'shopify-store': {
    slug: 'shopify-store',
    fixture: 'lumen',
    url: 'https://lumen-candle.example/products/amber-glow-candle',
    brand: 'Lumen Candle Co.',
    title: 'A Shopify product page',
    blurb:
      'A candle shop whose price exists only in structured data, whose reviews load in the browser, and whose robots.txt turns some AI crawlers away.',
  },
  'webflow-site': {
    slug: 'webflow-site',
    fixture: 'northlight',
    url: 'https://northlight-studio.example/',
    brand: 'Northlight Studio',
    title: 'A Webflow business site',
    blurb:
      "An architecture studio's home page: readable and open to crawlers, with one metadata gap.",
  },
  'wordpress-store': {
    slug: 'wordpress-store',
    fixture: 'fernhill',
    url: 'https://fernhill-botanics.example/product/monstera-deliciosa/',
    brand: 'Fernhill Botanics',
    title: 'A WordPress and WooCommerce product page',
    blurb:
      'A plant shop where every scored check passes. Botside says so, and lists what Google still recommends.',
  },
};

/** The landing page's hero: the product of the Shopify sample. */
export const HERO = {
  slug: 'shopify-store',
  productName: 'Amber Glow Candle',
  price: '$34.00',
} as const;
