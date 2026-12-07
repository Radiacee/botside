import type {
  PageFacts,
  PageType,
  PlatformDetection,
  SiteType,
  StructuredData,
} from '../types';

/** A product page path, optionally after a locale segment: `/products/mug`, `/en-ca/product/mug/`. */
export const PRODUCT_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products?\/[^/]+\/?$/i;

// A locale's home page, such as /en or /en-us/ (the locale grammar of PRODUCT_PATH_RE).
const LOCALE_HOME_RE = /^\/[a-z]{2}(?:-[a-z]{2})?\/?$/i;

// A cart path, optionally after a locale segment: /cart, /cart/add, /en-ca/cart. Not
// /cartoons. A link under /products/ is no sign of a store on its own: a software
// company's marketing site names its offerings so too (calibration, first run).
const STORE_LINK_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?cart(?:\/|$)/i;

const PRODUCT_TYPES: readonly string[] = ['Product', 'ProductGroup'];

/**
 * Whether the site sells and what kind of page this is. `url` is the page's final URL,
 * after redirects. A store: the platform sells, the page has product data (a Product or
 * ProductGroup node, or `og:type` product), or it links on its own origin to the cart.
 * Links to product pages alone do not make a store. A product page: product data, or a
 * product path. The home page: `/` or a locale root.
 */
export function detectSiteType(input: {
  detection: PlatformDetection;
  facts: PageFacts;
  structured: StructuredData;
  url: string;
}): { siteType: SiteType; pageType: PageType } {
  const pageUrl = URL.parse(input.url);
  const productData =
    hasProductNode(input.structured) || ogType(input.facts) === 'product';
  const store =
    input.detection.ecommerce ||
    productData ||
    hasStoreLink(input.facts, pageUrl);
  return {
    siteType: store ? 'store' : 'site',
    pageType: pageTypeOf(productData, pageUrl?.pathname ?? null),
  };
}

function pageTypeOf(productData: boolean, path: string | null): PageType {
  if (productData) return 'product';
  if (path === null) return 'other';
  if (PRODUCT_PATH_RE.test(path)) return 'product';
  if (path === '/' || LOCALE_HOME_RE.test(path)) return 'home';
  return 'other';
}

function hasProductNode(structured: StructuredData): boolean {
  return structured.nodes.some((node) =>
    node.types.some((type) => PRODUCT_TYPES.includes(type)),
  );
}

function ogType(facts: PageFacts): string | null {
  const value: string | undefined = facts.og['og:type'];
  return value === undefined ? null : value.trim().toLowerCase();
}

function hasStoreLink(facts: PageFacts, pageUrl: URL | null): boolean {
  if (pageUrl === null) return false;
  return facts.links.some(({ href }) => {
    const link = URL.parse(href, pageUrl);
    return (
      link !== null &&
      link.origin === pageUrl.origin &&
      STORE_LINK_RE.test(link.pathname)
    );
  });
}
