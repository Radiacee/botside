import type { SiteDefinition } from '../../server';

// A single-page app whose server answers every path, robots.txt and sitemap.xml included,
// with its one prerendered page.
export const site: SiteDefinition = {
  fallback: () => ({ file: 'public/index.html' }),
};
