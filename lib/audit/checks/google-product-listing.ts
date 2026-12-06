import type {
  CheckDefinition,
  Detail,
  OfferFacts,
  ProductFacts,
} from '../../types';
import { LISTING_NAMES, listingProduct } from '../merchant-listing';
import { listPhrase } from '../wording';

// What Google requires for merchant listings, as `data.missingRequired` names it, and how
// a summary says it.
type Requirement =
  'name' | 'image' | 'offers.price' | 'offers.priceCurrency' | 'single Offer';
const PHRASES: Record<Requirement, string> = {
  name: 'a name',
  image: 'an image',
  'offers.price': 'a price above zero',
  'offers.priceCurrency': 'a currency',
  'single Offer': 'a single offer instead of a price range',
};

const hasPrice = (offer: OfferFacts) => offer.price !== null && offer.price > 0;
const hasCurrency = (offer: OfferFacts) => offer.priceCurrency !== null;

function offerGaps(offer: OfferFacts): Requirement[] {
  const gaps: Requirement[] = [];
  if (!hasPrice(offer)) gaps.push('offers.price');
  if (!hasCurrency(offer)) gaps.push('offers.priceCurrency');
  return gaps;
}

// The offer Google would read: the single Offer (or, when there is none, the
// AggregateOffer) with the fewest gaps, the first of them on a tie. Null without offers.
function mainOffer(offers: readonly OfferFacts[]): OfferFacts | null {
  const singles = offers.filter((offer) => offer.type === 'Offer');
  let main: OfferFacts | null = null;
  for (const offer of singles.length > 0 ? singles : offers) {
    if (main === null || offerGaps(offer).length < offerGaps(main).length) {
      main = offer;
    }
  }
  return main;
}

// What the product lacks of Google's requirements, in the order of `PHRASES`.
function missingRequired(
  product: ProductFacts,
  offer: OfferFacts | null,
): Requirement[] {
  const missing: Requirement[] = [];
  if (product.name === null) missing.push('name');
  if (product.images.length === 0) missing.push('image');
  if (offer === null) {
    missing.push('offers.price', 'offers.priceCurrency');
  } else {
    missing.push(...offerGaps(offer));
    if (offer.type === 'AggregateOffer') missing.push('single Offer');
  }
  return missing;
}

function presence(label: string, found: boolean): Detail {
  return {
    label,
    value: found ? 'Found' : 'Not found',
    status: found ? 'pass' : 'fail',
  };
}

function offerDetail(offer: OfferFacts | null): Detail {
  if (offer === null) return presence('Offer', false);
  return offer.type === 'Offer'
    ? { label: 'Offer', value: 'Single offer', status: 'pass' }
    : {
        label: 'Offer',
        value: 'Price range only (AggregateOffer)',
        status: 'fail',
      };
}

export const check: CheckDefinition = {
  id: 'google.product-listing',
  group: 'google',
  title: 'Eligible for Google merchant listings',
  evidence: {
    level: 'required',
    scope: 'Required by Google for merchant listings',
    sourceIds: ['google-merchant-listing', 'ahrefs-schema-study'],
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
        status: 'fail',
        summary: `${names.page} has no Product structured data, so its product is not eligible for Google merchant listings.`,
        page,
        fixIds: ['product-jsonld'],
        data: { missingRequired: ['Product'] },
      };
    }
    const offer = mainOffer(product.offers);
    const missing = missingRequired(product, offer);
    const details = [
      presence('Name', product.name !== null),
      presence('Image', product.images.length > 0),
      offerDetail(offer),
      presence('Price above zero', offer !== null && hasPrice(offer)),
      presence('Currency', offer !== null && hasCurrency(offer)),
    ];
    if (missing.length > 0) {
      return {
        status: 'fail',
        summary: `${names.product} is not eligible for Google merchant listings, because its structured data lacks ${listPhrase(missing.map((item) => PHRASES[item]))}.`,
        details,
        page,
        fixIds: ['product-jsonld'],
        data: { missingRequired: missing },
      };
    }
    return {
      status: 'pass',
      summary: `${names.product} is eligible for Google merchant listings: its structured data has a name, an image and a single offer with a price and currency.`,
      details,
      page,
      data: { missingRequired: [] },
    };
  },
};
