import type { RouteResponse, SiteDefinition } from '../../server';

// The Ajax API product JSON (`/products/<handle>.js`) exists for the first three products of
// /products.json, the ones whose variant barcodes a catalog sample can read. The files sit
// outside public/ as .json.
const AJAX_PRODUCTS = ['amber-glow-candle', 'cedar-and-sage-candle', 'wick-trimmer'];

// A Shopify store: every response carries the headers Shopify's storefront sends.
export const site: SiteDefinition = {
  defaultHeaders: {
    'powered-by': 'Shopify',
    'x-shopid': '63018827590',
  },
  routes: Object.fromEntries(
    AJAX_PRODUCTS.map((handle): [string, RouteResponse] => [
      `/products/${handle}.js`,
      { file: `ajax/${handle}.json` },
    ]),
  ),
};
