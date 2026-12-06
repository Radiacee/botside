import type { CheckOutcome, ProductFacts, Snapshot } from '../types';
import { pageReadable, productContext } from './context';

// Microdata item types that hold a product. Botside reads product properties from JSON-LD
// only, so a product in microdata cannot be checked.
const PRODUCT_TYPES = ['Product', 'ProductGroup'];

/** The page a merchant-listing check reports on. */
export type ListingPage = 'input' | 'sample-product';

/** How a summary names the product's page, and the product itself, at the start of a sentence. */
export const LISTING_NAMES: Record<
  ListingPage,
  { page: string; product: string }
> = {
  input: { page: 'This page', product: 'This product' },
  'sample-product': {
    page: 'The sample product page',
    product: 'The sample product',
  },
};

/** The product data a merchant-listing check reads. */
export interface ListingProduct {
  /** The page's main Product or ProductGroup; null when it has no Product structured data. */
  product: ProductFacts | null;
  page: ListingPage;
}

/**
 * What the Google merchant-listing checks read: the product of the input page, or of the
 * sample product page when the input is not a product page. When there is nothing to
 * read, the outcome to report instead: the input page could not be read (`unknown`), the
 * site is not a store (`na`), no product page could be read (`unknown`), or the product is
 * described only in microdata (`unknown`).
 */
export function listingProduct(
  s: Snapshot,
): ListingProduct | { outcome: CheckOutcome } {
  if (!pageReadable(s.page)) {
    return {
      outcome: {
        status: 'unknown',
        summary:
          'The page could not be read, so its product data could not be checked.',
      },
    };
  }
  if (s.siteType === 'site') {
    return {
      outcome: {
        status: 'na',
        summary:
          'This looks like a content site rather than a store, so Google merchant listings do not apply.',
      },
    };
  }
  const context = productContext(s);
  if (!pageReadable(context) || context.structured === null) {
    return {
      outcome: {
        status: 'unknown',
        summary:
          'Botside could not read a product page on this store; scan a product URL to check its product data.',
      },
    };
  }
  const page: ListingPage = context === s.page ? 'input' : 'sample-product';
  const inMicrodata = context.structured.microdataTypes.some((type) =>
    PRODUCT_TYPES.includes(type),
  );
  if (context.product === null && inMicrodata) {
    return {
      outcome: {
        status: 'unknown',
        summary: `${LISTING_NAMES[page].page} describes its product in microdata, which Botside does not read, so its product data could not be checked.`,
        page,
      },
    };
  }
  return { product: context.product, page };
}
