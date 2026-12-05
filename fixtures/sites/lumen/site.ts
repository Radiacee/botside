import type { SiteDefinition } from '../../server';

// A Shopify store: every response carries the headers Shopify's storefront sends.
export const site: SiteDefinition = {
  defaultHeaders: {
    'powered-by': 'Shopify',
    'x-shopid': '63018827590',
  },
};
