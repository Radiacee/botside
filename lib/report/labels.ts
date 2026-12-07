import { clip } from '../audit/wording';
import { POLICY } from '../data/policy-facts';
import type { CatalogGapId, FetchId, Group } from '../ids';
import type { Refusal } from '../server/admission';
import type {
  EvidenceLevel,
  FactState,
  FetchErrorCode,
  SampleNotUsed,
  FieldState,
  Fix,
  PlatformDetection,
  Status,
  Weight,
} from '../types';
import type { CatalogNotice, SummaryNotice, SummarySource } from './view-types';

// The words the interface shows for the values of the engine, the fix kit and the catalog.

export const STATUS_LABELS: Readonly<Record<Status, string>> = {
  pass: 'Pass',
  warn: 'Warning',
  fail: 'Fail',
  info: 'Info',
  na: 'Not applicable',
  unknown: 'Unknown',
};

export const EVIDENCE_LABELS: Readonly<Record<EvidenceLevel, string>> = {
  required: 'REQUIRED',
  strong: 'STRONG',
  emerging: 'EMERGING',
  unproven: 'UNPROVEN',
};

export const EVIDENCE_MEANINGS: Readonly<
  Record<EvidenceLevel, { meaning: string; scoreEffect: string }>
> = {
  required: {
    meaning:
      'A documented rule of the system that consumes it, such as Google merchant listings or the robots standard.',
    scoreEffect: 'Scored',
  },
  strong: {
    meaning:
      'The mechanism is directly observable: a blocked bot cannot read, and a crawler that runs no JavaScript cannot see content that JavaScript renders.',
    scoreEffect: 'Scored',
  },
  emerging: {
    meaning:
      'A real specification with early adoption and low cost. Its payoff cannot be measured yet.',
    scoreEffect: 'Scored at low weight, or informational',
  },
  unproven: {
    meaning: 'Widely recommended, but studies show no measurable effect.',
    scoreEffect: 'Never scored',
  },
};

export const FACT_STATE_LABELS: Readonly<Record<FactState, string>> = {
  found: 'found',
  'jsonld-only': 'only in structured data',
  missing: 'missing',
  unknown: 'could not be read',
};

export const FIELD_STATE_LABELS: Readonly<Record<FieldState, string>> = {
  present: 'ok',
  missing: 'missing',
  unknown: 'not read',
};

export const FETCH_LABELS: Readonly<Record<FetchId, string>> = {
  robots: 'robots.txt',
  page: 'The page',
  sitemap: 'Sitemap',
  llms: 'llms.txt',
  agentsMd: 'agents.md',
  ucp: 'UCP profile',
  markdown: 'Markdown version',
  productsJson: 'Product list',
  productPage: 'Sampled product page',
};

/** Why a product page read for the sample is not the sample, after its row's label. */
export const SAMPLE_NOT_USED_LABELS: Readonly<Record<SampleNotUsed, string>> = {
  'passed-over-noindex': 'passed over: noindex',
  'not-used-unreadable': 'not used: could not be read',
};

export const FETCH_FAILURE_LABELS: Readonly<Record<FetchErrorCode, string>> = {
  'invalid-url': 'not a valid address',
  'blocked-url': 'refused: not a public web address',
  'self-scan': 'refused: leads back to Botside',
  dns: 'host not found',
  'blocked-address': 'refused: not a public address',
  timeout: 'timed out',
  'too-many-redirects': 'too many redirects',
  tls: 'TLS error',
  network: 'network error',
  'bad-content-type': 'not read: unsupported file type',
  'budget-exceeded': 'skipped: the scan ran out of budget',
  'robots-disallowed': 'not fetched: robots.txt disallows it',
};

export const EFFORT_LABELS: Readonly<Record<Fix['effort'], string>> = {
  minutes: 'A few minutes',
  hour: 'About an hour',
  'half-day': 'About half a day',
};

export const ROLE_LABELS: Readonly<Record<Fix['role'], string>> = {
  owner: 'For the site owner',
  developer: 'For a developer',
  content: 'For whoever writes the content',
};

export const GROUP_LABELS: Readonly<Record<Group, string>> = {
  reach: 'Reach',
  read: 'Read',
  google: 'Google eligibility',
  agents: 'Agent protocols',
};

export const GAP_LABELS: Readonly<Record<CatalogGapId, string>> = {
  'thin-description': 'thin description',
  'single-image': 'fewer than two images',
  'missing-sku': 'a variant without a SKU',
  'missing-vendor': 'no vendor',
  'missing-product-type': 'no product type',
  'missing-barcode': 'a variant without a barcode',
};

export const CONFIDENCE_LABELS: Readonly<
  Record<PlatformDetection['confidence'], string>
> = {
  high: 'high confidence',
  medium: 'medium confidence',
  low: 'low confidence',
};

export const CATALOG_NOTICES: Readonly<Record<CatalogNotice, string>> = {
  'rate-limited':
    'Too many scans from your address or of this site. Try the product data sample again in a few minutes.',
  busy: 'Botside is running as many scans as it can. Try again in a few seconds.',
  // Shown with the offer, both when no scan ran and after an expired report's redirect
  // started a fresh one, so it says only what happened and what to do next.
  'no-report':
    'No report was cached for this address, so the sample was not taken. When a report of this address is ready, ask for the sample again with the button below.',
  'not-shopify':
    "The product data sample reads a Shopify store's public product data. This report is not for a Shopify store.",
};

/** The notices of the report's Summary section, from `?summary=`. */
export const SUMMARY_NOTICES: Readonly<Record<SummaryNotice, string>> = {
  'rate-limited':
    'Too many summaries were asked for from your address. Try again in a few minutes.',
  'no-report':
    'No report was cached for this address, so no summary was written. When a report of this address is ready, ask again with the button below.',
};

/** The note under a written summary: who wrote it. */
export const SUMMARY_SOURCE_NOTES: Readonly<Record<SummarySource, string>> = {
  model:
    'Written by an AI model from the check results, not from the page. It can be wrong: the checks below are the record.',
  fallback: 'Written by Botside from the check results, without an AI model.',
};

/** The names the two merchant-listing checks put into `fixContext.product`, as the Google panel shows them. */
export const PRODUCT_PROPERTY_LABELS: Readonly<Record<string, string>> = {
  Product: 'Product structured data',
  name: 'Name',
  image: 'Image',
  'offers.price': 'Price above zero',
  'offers.priceCurrency': 'Currency',
  'single Offer': 'A single offer, not a price range',
  availability: 'Availability',
  brand: 'Brand',
  identifier: 'GTIN, MPN or SKU',
  description: 'Description',
  rating: 'Ratings or reviews',
  shippingDetails: 'Shipping details',
  hasMerchantReturnPolicy: 'Return policy',
};

/** How a check's weight counts toward the score. */
export function weightNote(group: Group, weight: Weight): string {
  if (group === 'google') {
    return 'Reported in the Google panel, outside the score.';
  }
  if (group === 'agents' || weight === 'none') {
    return 'Informational: never scored.';
  }
  return `Counts toward the score (${weight} weight).`;
}

/** One sentence that says why a scan was refused. */
export function refusalMessage(refusal: Refusal): string {
  switch (refusal.code) {
    case 'invalid-url':
      return `That is not an address Botside can fetch (${refusal.reason}).`;
    case 'blocked-url':
      return `Botside only fetches public http and https addresses on their default ports (${refusal.reason}).`;
    case 'self-scan':
      return refusal.reason === 'own-bot'
        ? 'A request from BotsideBot cannot start an audit.'
        : 'Botside does not audit its own report pages or API.';
    case 'rate-limited':
      return refusal.scope === 'client'
        ? `Too many scans from your address. Try again in about ${waitText(refusal.retryAfterSeconds)}.`
        : `This site has been scanned several times in the last ${POLICY.windowMinutes} minutes. Try again in about ${waitText(refusal.retryAfterSeconds)}.`;
    case 'busy':
      return 'Botside is running as many scans as it can. Try again in a few seconds.';
    case 'internal':
      return 'The scan could not be completed.';
  }
}

/** A wait in words: seconds under a minute, else whole minutes rounded up. */
export function waitText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  if (whole < 60) return plural(whole, 'second');
  return plural(Math.ceil(whole / 60), 'minute');
}

/** An ISO 8601 time as '2026-12-06 10:00 UTC'; 'an unknown time' for a string that is not a date. */
export function formatScannedAt(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return 'an unknown time';
  const text = new Date(time).toISOString();
  return `${text.slice(0, 10)} ${text.slice(11, 16)} UTC`;
}

/** A size: '512 B', '61.2 KB', '2.0 MB'. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kilobytes = (bytes / 1024).toFixed(1);
  if (Number(kilobytes) < 1024) return `${kilobytes} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A duration: '12 ms', '1.5 s'. */
export function formatMs(ms: number): string {
  if (Math.round(ms) < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/** The fragment of a check or fix on the report page: 'check-reach-fetch', 'fix-product-jsonld'. */
export function anchorFor(kind: 'check' | 'fix', id: string): string {
  return `${kind}-${id.replace(/[^a-z0-9-]/gi, '-')}`;
}

/** The label of a product property; a name the table does not hold comes back as text, cut at 60 characters. */
export function propertyLabel(name: string): string {
  return Object.hasOwn(PRODUCT_PROPERTY_LABELS, name)
    ? PRODUCT_PROPERTY_LABELS[name]
    : clip(name, 60);
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}
