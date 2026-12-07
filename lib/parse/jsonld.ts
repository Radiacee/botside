import type {
  JsonLdBlock,
  JsonLdNode,
  OfferFacts,
  ProductFacts,
  StructuredData,
} from '../types';
import { SKIPPED_ELEMENTS, isElement, ownText, parseHtml, walk } from './dom';

type JsonObject = Record<string, unknown>;

// `https://schema.org/Product`, `http://schema.org/Product` and `schema:Product` all
// name `Product`.
const SCHEMA_ORG = /^(?:https?:\/\/(?:www\.)?schema\.org\/|schema:)/i;
const GTIN_PROPERTIES = ['gtin8', 'gtin12', 'gtin13', 'gtin14', 'gtin'];
// A plain number, with a dot or a comma before the decimals.
const NUMBER = /^[-+]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;
// A comma before exactly three digits may separate thousands (`1,299`): ambiguous.
const THOUSANDS = /^[-+]?\d+,\d{3}$/;

/**
 * The JSON-LD blocks and microdata item types of `html`. JSON-LD is parsed as data and
 * never run; `@graph`, top-level arrays and nested `mainEntity` are flattened into
 * `nodes`. Never throws.
 */
export function extractStructuredData(html: string): StructuredData {
  const scripts: string[] = [];
  const microdataTypes = new Set<string>();
  walk(parseHtml(html), (node) => {
    if (!isElement(node)) return true;
    if (SKIPPED_ELEMENTS.has(node.name)) return false;
    if (node.name === 'script' && isJsonLd(node.attribs.type)) {
      scripts.push(ownText(node));
    }
    for (const type of (node.attribs.itemtype ?? '').split(/\s+/)) {
      const name = schemaType(type);
      if (name !== '') microdataTypes.add(name);
    }
    return true;
  });

  const blocks: JsonLdBlock[] = [];
  const nodes: JsonLdNode[] = [];
  scripts.forEach((text, index) => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      blocks.push({ index, ok: false, error: message, types: [] });
      return;
    }
    const first = nodes.length;
    collectNodes(value, nodes);
    const types = new Set<string>();
    for (let i = first; i < nodes.length; i++) {
      for (const type of nodes[i].types) types.add(type);
    }
    blocks.push({ index, ok: true, error: null, types: [...types] });
  });
  return { blocks, nodes, microdataTypes: [...microdataTypes] };
}

/** The nodes of type `type`, named by its short name or a schema.org IRI. */
export function findNodes(sd: StructuredData, type: string): JsonLdNode[] {
  const wanted = schemaType(type);
  return sd.nodes.filter((node) => node.types.includes(wanted));
}

/**
 * The page's main Product or ProductGroup: the one whose `url` or `@id`, without query and
 * fragment, is `pageUrl`, else the first. A ProductGroup's variants supply the offers,
 * images and identifiers. Null when there is none.
 */
export function extractProduct(
  sd: StructuredData,
  pageUrl: string,
): ProductFacts | null {
  const products = sd.nodes.filter(
    (node) =>
      node.types.includes('Product') || node.types.includes('ProductGroup'),
  );
  if (products.length === 0) return null;
  const page = pageKey(pageUrl, pageUrl);
  const main =
    (page !== null &&
      products.find((node) =>
        [...asArray(node.data.url), ...asArray(node.data['@id'])].some(
          (id) => typeof id === 'string' && pageKey(id, pageUrl) === page,
        ),
      )) ||
    products[0];
  return productFacts(main);
}

/* JSON-LD nodes */

function isJsonLd(type: string | undefined): boolean {
  return (
    (type ?? '').split(';')[0].trim().toLowerCase() === 'application/ld+json'
  );
}

function schemaType(type: string): string {
  return type.trim().replace(SCHEMA_ORG, '');
}

/**
 * The types an `@type` value names, each once, as short names: a schema.org IRI such as
 * `https://schema.org/Store` gives `Store`. Anything but a string, or an array of them, gives
 * none.
 */
export function typesOf(value: unknown): string[] {
  const types = new Set<string>();
  for (const entry of asArray(value)) {
    if (typeof entry !== 'string') continue;
    const type = schemaType(entry);
    if (type !== '') types.add(type);
  }
  return [...types];
}

// Adds the typed objects of a parsed block to `nodes` in document order: each object,
// then its @graph, then its mainEntity. Iterative, so deep JSON cannot overflow the stack.
function collectNodes(value: unknown, nodes: JsonLdNode[]): void {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const item = pending.pop();
    if (Array.isArray(item)) {
      for (let i = item.length - 1; i >= 0; i--) pending.push(item[i]);
      continue;
    }
    if (!isObject(item)) continue;
    const types = typesOf(item['@type']);
    if (types.length > 0) nodes.push({ types, data: item });
    if (item.mainEntity !== undefined) pending.push(item.mainEntity);
    if (item['@graph'] !== undefined) pending.push(item['@graph']);
  }
}

/* products */

function productFacts(node: JsonLdNode): ProductFacts {
  const sources = [
    node.data,
    ...asArray(node.data.hasVariant).filter(isObject),
  ];
  const first = <T>(read: (source: JsonObject) => T | null): T | null => {
    for (const source of sources) {
      const value = read(source);
      if (value !== null) return value;
    }
    return null;
  };
  return {
    nodeType: node.types.includes('ProductGroup') ? 'ProductGroup' : 'Product',
    name: first((source) => text(source.name)),
    images: [...new Set(sources.flatMap((source) => imageUrls(source.image)))],
    description: first((source) => text(source.description)),
    brand: first((source) => brandName(source.brand)),
    sku: first((source) => text(source.sku)),
    gtin: first((source) => {
      for (const property of GTIN_PROPERTIES) {
        const gtin = text(source[property]);
        if (gtin !== null) return gtin;
      }
      return null;
    }),
    mpn: first((source) => text(source.mpn)),
    offers: sources.flatMap((source) => offerFacts(source.offers)),
    rating: first((source) => ratingFacts(source.aggregateRating)),
    reviewCount:
      first(
        (source) => asArray(source.review).filter(isObject).length || null,
      ) ?? 0,
  };
}

function offerFacts(value: unknown): OfferFacts[] {
  const offers: OfferFacts[] = [];
  for (const offer of asArray(value)) {
    if (!isObject(offer)) continue;
    const fact = offerFact(offer);
    offers.push(fact);
    // An AggregateOffer's own offers follow it, each listed on its own.
    if (fact.type === 'AggregateOffer') {
      for (const inner of asArray(offer.offers)) {
        if (isObject(inner)) offers.push(offerFact(inner));
      }
    }
  }
  return offers;
}

function offerFact(offer: JsonObject): OfferFacts {
  const aggregate = typesOf(offer['@type']).includes('AggregateOffer');
  const availability = text(offer.availability);
  const specifications = asArray(offer.priceSpecification).filter(isObject);
  return {
    type: aggregate ? 'AggregateOffer' : 'Offer',
    price:
      parseNumber(offer.price) ??
      (aggregate ? parseNumber(offer.lowPrice) : null) ??
      firstOf(specifications, (spec) => parseNumber(spec.price)),
    priceCurrency:
      text(offer.priceCurrency) ??
      firstOf(specifications, (spec) => text(spec.priceCurrency)),
    availability: availability === null ? null : schemaType(availability),
    hasShippingDetails: isPresent(offer.shippingDetails),
    hasReturnPolicy: isPresent(offer.hasMerchantReturnPolicy),
  };
}

// The first value `read` finds among `items`, or null. An offer can give its price only in
// `priceSpecification` (one PriceSpecification or a list of them), as WooCommerce does.
function firstOf<T, V>(
  items: readonly T[],
  read: (item: T) => V | null,
): V | null {
  for (const item of items) {
    const value = read(item);
    if (value !== null) return value;
  }
  return null;
}

function ratingFacts(value: unknown): ProductFacts['rating'] {
  const rating = asArray(value).find(isObject);
  if (rating === undefined) return null;
  return {
    value: parseNumber(rating.ratingValue),
    count: parseNumber(rating.reviewCount) ?? parseNumber(rating.ratingCount),
  };
}

function brandName(value: unknown): string | null {
  for (const brand of asArray(value)) {
    const name = isObject(brand) ? text(brand.name) : text(brand);
    if (name !== null) return name;
  }
  return null;
}

function imageUrls(value: unknown): string[] {
  const urls: string[] = [];
  for (const image of asArray(value)) {
    const url = isObject(image)
      ? (text(image.url) ?? text(image.contentUrl))
      : text(image);
    if (url !== null) urls.push(url);
  }
  return urls;
}

/* values */

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A property's values: JSON-LD allows one value or an array of them.
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

// The first string or number among a property's values, whitespace collapsed. A value
// object (`{"@value": …}`) gives its value.
function text(value: unknown): string | null {
  for (const entry of asArray(value)) {
    const raw = isObject(entry) ? entry['@value'] : entry;
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    if (typeof raw !== 'string') continue;
    const collapsed = raw.replace(/\s+/g, ' ').trim();
    if (collapsed !== '') return collapsed;
  }
  return null;
}

// A number given as a number or a numeric string; `"18,50"` reads as 18.5, while
// `"1,299"` could mean 1299 and reads as nothing.
function parseNumber(value: unknown): number | null {
  const first = asArray(value)[0];
  const raw = isObject(first) ? first['@value'] : first;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!NUMBER.test(trimmed) || THOUSANDS.test(trimmed)) return null;
  return Number(trimmed.replace(',', '.'));
}

function isPresent(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return isObject(value) && Object.keys(value).length > 0;
}

// A URL without query and fragment, to compare a node's url or @id with the page.
function pageKey(value: string, base: string): string | null {
  if (value.trim() === '') return null;
  try {
    const url = new URL(value.trim(), base);
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
