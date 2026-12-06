import type { CheckDefinition, Detail, ProductFacts } from '../../types';
import { LISTING_NAMES, listingProduct } from '../merchant-listing';
import { listPhrase } from '../wording';

// The seven properties Botside checks of those Google recommends for merchant listings: the
// name `data.missingRecommended` uses, the detail label, how a summary says it, and whether
// the product has it.
const RECOMMENDED: readonly {
  name: string;
  label: string;
  phrase: string;
  has: (product: ProductFacts) => boolean;
}[] = [
  {
    name: 'availability',
    label: 'Availability',
    phrase: 'availability',
    has: (p) => p.offers.some((offer) => offer.availability !== null),
  },
  {
    name: 'brand',
    label: 'Brand',
    phrase: 'a brand',
    has: (p) => p.brand !== null,
  },
  {
    name: 'identifier',
    label: 'GTIN, MPN or SKU',
    phrase: 'a product identifier (GTIN, MPN or SKU)',
    has: (p) => p.gtin !== null || p.mpn !== null || p.sku !== null,
  },
  {
    name: 'description',
    label: 'Description',
    phrase: 'a description',
    has: (p) => p.description !== null,
  },
  {
    name: 'rating',
    label: 'Ratings or reviews',
    phrase: 'ratings or reviews',
    has: (p) => p.rating !== null || p.reviewCount > 0,
  },
  {
    name: 'shippingDetails',
    label: 'Shipping details',
    phrase: 'shipping details',
    has: (p) => p.offers.some((offer) => offer.hasShippingDetails),
  },
  {
    name: 'hasMerchantReturnPolicy',
    label: 'Return policy',
    phrase: 'a return policy',
    has: (p) => p.offers.some((offer) => offer.hasReturnPolicy),
  },
];

export const check: CheckDefinition = {
  id: 'google.product-recommended',
  group: 'google',
  title: 'Recommended product properties',
  evidence: {
    level: 'required',
    scope: 'Recommended by Google for merchant listings',
    sourceIds: ['google-merchant-listing'],
  },
  weight: 'none',
  fixIds: ['product-jsonld'],
  run: (s) => {
    const read = listingProduct(s);
    if ('outcome' in read) return read.outcome;
    const { product, page } = read;
    const names = LISTING_NAMES[page];
    if (product === null) {
      return {
        status: 'na',
        summary: `${names.page} has no Product structured data, so there are no recommended properties to check.`,
        page,
      };
    }
    const missing = RECOMMENDED.filter((item) => !item.has(product));
    const details: Detail[] = RECOMMENDED.map((item) =>
      missing.includes(item)
        ? { label: item.label, value: 'Not found', status: 'warn' }
        : { label: item.label, value: 'Found', status: 'pass' },
    );
    if (missing.length === 0) {
      return {
        status: 'pass',
        summary: `${names.product}'s structured data has all ${RECOMMENDED.length} recommended properties that Botside checks for Google merchant listings.`,
        details,
        page,
        data: { missingRecommended: [] },
      };
    }
    const count =
      missing.length === 1 ? 'one property' : `${missing.length} properties`;
    return {
      status: 'warn',
      summary: `${names.product}'s structured data lacks ${count} Google recommends for merchant listings: ${listPhrase(
        missing.map((item) => item.phrase),
        RECOMMENDED.length,
      )}.`,
      details,
      page,
      fixIds: ['product-jsonld'],
      data: { missingRecommended: missing.map((item) => item.name) },
    };
  },
};
