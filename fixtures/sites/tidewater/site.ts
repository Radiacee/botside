import type { RouteResponse, SiteDefinition } from '../../server';

// The Ajax API product JSON (`/products/<handle>.js`) exists for three products, the ones
// whose variant barcodes a catalog sample can read. The files sit outside public/ as .json.
const AJAX_PRODUCTS = [
  'ethiopia-guji-250g',
  'house-espresso-1kg',
  'gooseneck-kettle',
];

// A Shopify store: every response carries the headers Shopify's storefront sends.
export const site: SiteDefinition = {
  defaultHeaders: {
    'powered-by': 'Shopify',
    'x-shopid': '58312904721',
  },
  routes: Object.fromEntries(
    AJAX_PRODUCTS.map((handle): [string, RouteResponse] => [
      `/products/${handle}.js`,
      { file: `ajax/${handle}.json` },
    ]),
  ),
};
