import type { CheckOutcome, ProductFacts, Snapshot } from '../types';
import { type ProductContext, readableProductContext } from './facts';

// Microdata item types that hold a product. Botside reads product properties from JSON-LD
// only, so a product in microdata cannot be checked.
const PRODUCT_TYPES = ['Product', 'ProductGroup'];

/** The page a merchant-listing check reports on. */
export type ListingPage = ProductContext['where'];

/** How a summary names the product's page, and the product itself, at the start of a sentence. */
export const LISTING_NAMES: Record<
  ListingPage,
  { page: string; product: string }
> = {
  input: { page: 'This page', product: 'This product' },
  'sample-product': {
    page: 'The sampled product page',
    product: 'The sampled product',
  },
};

/** The product data a merchant-listing check reads. */
export interface ListingProduct {
  /** The page's main Product or ProductGroup; null when it has no Product structured data. */
  product: ProductFacts | null;
  page: ListingPage;
}

/**
 * What the Google merchant-listing checks read: the product of the page that holds it (see
 * `readableProductContext`). When there is nothing to read, the outcome to report instead:
 * `readableProductContext`'s, or `unknown` when the product is described only in microdata.
 */
export function listingProduct(
  s: Snapshot,
): ListingProduct | { outcome: CheckOutcome } {
  const context = readableProductContext(s, 'product data');
  if (!context.ok) return { outcome: context.outcome };
  const { page, where } = context;
  const inMicrodata = page.structured.microdataTypes.some((type) =>
    PRODUCT_TYPES.includes(type),
  );
  if (page.product === null && inMicrodata) {
    return {
      outcome: {
        status: 'unknown',
        summary: `${LISTING_NAMES[where].page} describes its product in microdata, which Botside does not read, so its product data could not be checked.`,
        page: where,
      },
    };
  }
  return { product: page.product, page: where };
}
