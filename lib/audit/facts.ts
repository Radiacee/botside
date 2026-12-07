import { LIMITS, THRESHOLDS } from '../config';
import { detectChallengePage } from '../detect/challenge';
import { parsePage } from '../parse/html';
import type { FetchId } from '../ids';
import type {
  ChallengeDetection,
  CheckOutcome,
  FactState,
  FetchErrorCode,
  FetchResult,
  PageSnapshot,
  Snapshot,
} from '../types';
import {
  pageNoindex,
  pageReadable,
  productContext,
  type ReadablePage,
} from './context';

/*
 * Helpers shared by the checks: what a crawler that runs no JavaScript can read about a
 * product, which page holds the product, why a page or file could not be read (in the one
 * sentence every check gives), which origins robots.txt can judge, and plain-language
 * wording.
 */

/* visible prices */

// ISO 4217 codes that stores print beside prices, in capitals. Codes that are also common
// words or units in capitals are left out (ALL, CUP, PEN, TOP, TRY, COP, GHS, and AWG, the
// wire gauge), so "SHOP ALL 25" or "16 AWG" is not a price.
// prettier-ignore
const CURRENCY_CODES = [
  'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'RMB', 'HKD', 'TWD', 'KRW', 'SGD', 'MYR', 'IDR',
  'PHP', 'THB', 'VND', 'INR', 'PKR', 'LKR', 'BDT', 'NPR', 'AUD', 'NZD', 'CAD', 'MXN',
  'BRL', 'ARS', 'CLP', 'UYU', 'CHF', 'SEK', 'NOK', 'DKK', 'ISK', 'PLN', 'CZK', 'HUF',
  'RON', 'BGN', 'RSD', 'UAH', 'ILS', 'NIS', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR',
  'JOD', 'EGP', 'ZAR', 'NGN', 'KES', 'TND',
];
// Currencies that stores write as a word in Latin letters, before or after the amount.
const CURRENCY_WORDS = [
  'Rs',
  'Rp',
  'RM',
  'KSh',
  'kr',
  'Kr',
  'zł',
  'Kč',
  'lei',
  'TL',
];
// Currencies written in CJK script straight after the amount: yen, yuan and won.
const CJK_CURRENCY_UNITS = ['円', '元', '원'];

const WORD = [...CURRENCY_CODES, ...CURRENCY_WORDS].join('|');
// The end of an amount: its last digit, perhaps followed by a dash for "no cents" (19,–).
const AMOUNT_END = String.raw`\p{Nd}(?:[.,][-–])?`;
const VISIBLE_PRICE = new RegExp(
  [
    // A currency sign ($ € £ ¥ ₱ ₹ …) before or after the amount: $18.00, 1.299,00 €.
    String.raw`\p{Sc}\s*\p{Nd}`,
    String.raw`${AMOUNT_END}\s*\p{Sc}`,
    // A currency code or word before or after the amount, as a whole word: USD 18, 18 EUR.
    String.raw`(?<![\p{L}\p{N}])(?:${WORD})\.?\s*\p{Nd}`,
    String.raw`${AMOUNT_END}\s*(?:${WORD})(?![\p{L}\p{N}])`,
    String.raw`\p{Nd}\s*(?:${CJK_CURRENCY_UNITS.join('|')})`,
  ].join('|'),
  'u',
);

/**
 * Whether `text` shows a price: an amount next to a currency sign, an ISO 4217 code or a
 * currency word, in any common format (`$18.00`, `1.299,00 €`, `₱1,299.00`, `18 EUR`,
 * `USD 18`, `1,980円`). A number alone (`2026`, `18 items`) is not a price.
 */
export function hasVisiblePrice(text: string): boolean {
  return VISIBLE_PRICE.test(text);
}

/* product facts */

export type ProductFact = 'name' | 'price' | 'availability' | 'description';
export type ProductFactStates = Record<ProductFact, FactState>;

/** The product facts in report order, with the labels the report shows for them. */
export const PRODUCT_FACT_LABELS: Readonly<Record<ProductFact, string>> = {
  name: 'Product name',
  price: 'Price',
  availability: 'Availability',
  description: 'Description',
};

const AVAILABILITY_TEXT =
  /in stock|out of stock|sold out|add to cart|add to bag|add to basket|pre-?order|unavailable/i;
// How much of the start of a product description must appear in the visible text.
const DESCRIPTION_START_LENGTH = 60;

/**
 * Where a crawler that runs no JavaScript finds each product fact on `p`: in the visible
 * text (`found`), only in the structured data (`jsonld-only`), or nowhere (`missing`). On a
 * page cut off at the size limit, a fact found nowhere is `unknown` instead, since the rest
 * of the page was never read. Meant for a readable page (see `pageReadable`); on a page
 * without facts nothing counts as visible, so the states come from the structured data alone.
 */
export function productFactStates(p: PageSnapshot): ProductFactStates {
  const text = p.facts?.visibleText ?? '';
  const offers = p.product?.offers ?? [];
  const nowhere: FactState =
    p.result.ok && p.result.truncated ? 'unknown' : 'missing';
  return {
    name: factState(
      (p.facts?.h1 ?? []).some((heading) => heading.trim() !== ''),
      (p.product?.name ?? null) !== null,
      nowhere,
    ),
    price: factState(
      hasVisiblePrice(text),
      offers.some((offer) => offer.price !== null),
      nowhere,
    ),
    availability: factState(
      AVAILABILITY_TEXT.test(text),
      offers.some((offer) => offer.availability !== null),
      nowhere,
    ),
    description: descriptionState(p, text, nowhere),
  };
}

function factState(
  visible: boolean,
  inStructuredData: boolean,
  nowhere: FactState,
): FactState {
  if (visible) return 'found';
  return inStructuredData ? 'jsonld-only' : nowhere;
}

// The start of the product description must be in the visible text. Without a
// description, a page with enough words is taken to describe the product itself.
function descriptionState(
  p: PageSnapshot,
  text: string,
  nowhere: FactState,
): FactState {
  const start = descriptionStart(p);
  if (start === '') {
    return (p.facts?.wordCount ?? 0) >= THRESHOLDS.thinTextWords
      ? 'found'
      : nowhere;
  }
  return withoutSpaces(normaliseText(text)).includes(withoutSpaces(start))
    ? 'found'
    : 'jsonld-only';
}

// The first characters of the product description as the page would show it. Structured
// data often holds the description's HTML, so it is read with the page parser: inline tags
// join words as they do on the page, and every entity decodes.
function descriptionStart(p: PageSnapshot): string {
  const description = p.product?.description ?? '';
  if (description === '') return '';
  return normaliseText(parsePage(description, p.url).visibleText).slice(
    0,
    DESCRIPTION_START_LENGTH,
  );
}

// Marks that one copy of a text may use where another has plain ones: WordPress, for one,
// curls the quotes of the page text but not those of its structured data.
const TYPOGRAPHIC_MARKS = /[‘’‚‛“”„‟‐‑‒–—―−]/g;
const PLAIN_MARKS = new Map([
  ...[...'‘’‚‛'].map((mark) => [mark, "'"] as const),
  ...[...'“”„‟'].map((mark) => [mark, '"'] as const),
  ...[...'‐‑‒–—―−'].map((mark) => [mark, '-'] as const),
]);

/** Text in one comparable form: compatibility characters, quotes, dashes, spacing, case. */
function normaliseText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(TYPOGRAPHIC_MARKS, (mark) => PLAIN_MARKS.get(mark) ?? mark)
    .replace(/-{2,}/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Compared without spaces, because two copies of a text may break words in different
// places: stripping the tags of `<p>…studio.</p><p>Speckled…</p>` leaves "studio.Speckled".
function withoutSpaces(text: string): string {
  return text.replace(/\s+/g, '');
}

/* why a page or file could not be read */

const FETCH_FAILURE_REASONS: Readonly<Record<FetchErrorCode, string>> = {
  'invalid-url': 'its address, or a redirect from it, is not valid',
  'blocked-url': 'it leads to an address Botside does not fetch',
  'self-scan': 'it leads back to Botside',
  dns: 'its domain name could not be found',
  'blocked-address': 'its domain points to a private network address',
  timeout: 'it timed out',
  'too-many-redirects': 'it redirected too many times',
  tls: 'the secure connection to it failed',
  network: 'the connection to it failed',
  'bad-content-type':
    'it is served as a file type Botside does not read, such as a compressed file or an image',
  'budget-exceeded': 'the scan reached its time or request limit first',
  'robots-disallowed': 'robots.txt disallows it',
};

// robots.txt failures that the page request would hit too: the site's name, its address or
// the connection to it.
const SITE_FAILURES = ['dns', 'blocked-address', 'tls', 'network'] as const;

/** The site could not be reached at all: how its robots.txt request failed. */
export interface UnreachableSite {
  code: (typeof SITE_FAILURES)[number];
  url: string; // the robots.txt URL requested
  ms: number;
  reason: string; // as a clause: "its domain name could not be found"
}

/**
 * Whether the site itself could not be reached: robots.txt failed in a way the page request
 * would too, so collection, following RFC 9309, requested nothing else. Null otherwise: a
 * timeout, an error status and Botside's own limits stay robots.txt findings. A failed fetch
 * does not say which redirect hop failed, so a robots.txt redirected to another host that
 * fails counts too.
 */
export function unreachableSite(s: Snapshot): UnreachableSite | null {
  const record = s.records.robots;
  const result = record?.result;
  if (
    s.robots.state !== 'unreachable' ||
    record === undefined ||
    result === undefined ||
    result.ok ||
    !isSiteFailure(result.code)
  ) {
    return null;
  }
  return {
    code: result.code,
    url: record.url,
    ms: result.ms,
    reason: FETCH_FAILURE_REASONS[result.code],
  };
}

function isSiteFailure(code: FetchErrorCode): code is UnreachableSite['code'] {
  return (SITE_FAILURES as readonly FetchErrorCode[]).includes(code);
}

/** A bot challenge that names the service that served it. */
export type NamedChallenge = ChallengeDetection & { vendor: string };

/**
 * The bot challenge page that a known service served instead of robots.txt, known by a
 * challenge header or title (`detectChallengePage`); it leaves robots.txt unreachable (see
 * `robotsFromFetch`): Botside could not read the rules, which says nothing about what they
 * are. Null otherwise, a bare 429 and an error page with an injected script included: such
 * a robots.txt stays unreachable or absent as its status says.
 */
export function robotsChallenge(s: Snapshot): NamedChallenge | null {
  const result = s.records.robots?.result;
  if (s.robots.state !== 'unreachable' || result === undefined) return null;
  const challenge = detectChallengePage(result);
  return challenge.vendor === null
    ? null
    : { ...challenge, vendor: challenge.vendor };
}

/**
 * Why a fetch gave nothing to read, as a clause that follows "because": "it timed out",
 * "it answered with HTTP 403".
 */
export function fetchProblem(s: Snapshot, result: FetchResult): string {
  if (result.ok) return `it answered with HTTP ${result.status}`;
  if (result.code !== 'robots-disallowed' || s.robots.state !== 'unreachable') {
    return FETCH_FAILURE_REASONS[result.code];
  }
  // The collector fetches nothing else when robots.txt is unreachable (RFC 9309).
  const site = unreachableSite(s);
  if (site !== null) return `the site could not be reached (${site.reason})`;
  const challenge = robotsChallenge(s);
  return challenge === null
    ? 'robots.txt could not be fetched'
    : `${challenge.vendor} served a bot challenge instead of robots.txt`;
}

/**
 * Why Botside sent no request for one of a site's files, as a clause to put after the file's
 * name ('' or ', because …'); null when a request was sent. Not sent: no record (the fetch did
 * not apply), a call the budget refused (`budget-exceeded` in 0 ms), or a URL robots.txt
 * disallowed before any request (`robots-disallowed` naming the record's own URL). A refused
 * redirect hop and a request the deadline cut short were sent (fact V24).
 */
export function notRequested(s: Snapshot, id: FetchId): { why: string } | null {
  const record = s.records[id];
  if (record === undefined) return { why: '' };
  const { result } = record;
  if (result.ok) return null;
  if (result.code === 'budget-exceeded') {
    return result.ms === 0
      ? { why: `, because ${FETCH_FAILURE_REASONS['budget-exceeded']}` }
      : null;
  }
  if (result.code !== 'robots-disallowed') return null;
  if ((result.url ?? record.url) !== record.url) return null;
  if (s.robots.state === 'unreachable') {
    return { why: `, because ${fetchProblem(s, result)}` };
  }
  return {
    why: ", because this site's robots.txt does not allow BotsideBot there",
  };
}

/**
 * Why the checks cannot read `p`, as a clause that follows "because": "it answered with
 * HTTP 404", "Cloudflare served a bot challenge instead".
 */
export function unreadableReason(s: Snapshot, p: PageSnapshot): string {
  const { result, challenge } = p;
  if (challenge.challenged) {
    return challenge.vendor === null
      ? 'a bot challenge was served instead'
      : `${challenge.vendor} served a bot challenge instead`;
  }
  if (!result.ok || result.status < 200 || result.status >= 300) {
    return fetchProblem(s, result);
  }
  return 'it is not an HTML page';
}

/**
 * How much of a page's HTML Botside reads, for a summary: "2 MB". A check of a page cut off
 * there says so, since the rest of the page was never read.
 */
export const HTML_LIMIT = `${LIMITS.maxHtmlBytes / (1024 * 1024)} MB`;

/**
 * What went wrong with an unreachable robots.txt, to follow "robots.txt": "answered with
 * HTTP 503", "could not be fetched because it timed out", or that a bot challenge was
 * served instead.
 */
export function robotsProblem(s: Snapshot): string {
  const result = s.records.robots?.result;
  if (result === undefined) return 'could not be fetched';
  const challenge = robotsChallenge(s);
  if (challenge !== null && result.ok) {
    return `could not be read because ${challenge.vendor} served a bot challenge instead (HTTP ${result.status})`;
  }
  return result.ok
    ? `answered with HTTP ${result.status}`
    : `could not be fetched because ${FETCH_FAILURE_REASONS[result.code]}`;
}

/**
 * The `unknown` outcome of a check of the input page when that page could not be read.
 * `what` names what the check looks at: "whether it can be indexed".
 */
export function unreadablePage(s: Snapshot, what: string): CheckOutcome {
  return {
    status: 'unknown',
    summary: `This page could not be read because ${unreadableReason(s, s.page)}, so Botside could not check ${what}.`,
  };
}

/* which page the product checks read */

/** The readable page that holds the product, and whether it is the input page. */
export interface ProductContext {
  page: ReadablePage;
  where: 'input' | 'sample-product';
}

/** The readable page that holds the product, or the outcome a product check returns instead. */
export type ProductContextResult =
  ({ ok: true } & ProductContext) | { ok: false; outcome: CheckOutcome };

/**
 * The page a product check reads: the input page when it is a product page, else the
 * sampled product page. The early outcomes: `unknown` when the input page could not be
 * read, `na` for a site that sells nothing, and `unknown` (asking for a product URL) when a
 * store has no readable product page, or only sampled ones that are noindex: collection
 * passes over a noindex sample when it can, and one it kept is a product hidden from search,
 * which says little about the store. `subject` names what the check looks at, such as
 * "product facts".
 */
export function readableProductContext(
  s: Snapshot,
  subject: string,
): ProductContextResult {
  if (!pageReadable(s.page)) {
    return { ok: false, outcome: unreadablePage(s, `its ${subject}`) };
  }
  if (s.siteType === 'site') {
    return early(
      'na',
      `This site does not appear to sell products, so there are no ${subject} to check.`,
    );
  }
  const context = productContext(s);
  if (context === null) {
    return early(
      'unknown',
      `Botside found no product page to sample on this store; scan a product URL to check its ${subject}.`,
    );
  }
  if (!pageReadable(context)) {
    return early(
      'unknown',
      `Botside could not read the sampled product page (${context.url}) because ${unreadableReason(s, context)}; scan a product URL to check its ${subject}.`,
    );
  }
  if (context !== s.page && pageNoindex(context)) {
    return early('unknown', noindexSampleSummary(s, context.url, subject));
  }
  return {
    ok: true,
    page: context,
    where: context === s.page ? 'input' : 'sample-product',
  };
}

// Every product page sampled is noindex: the kept one and those passed over before it.
function noindexSampleSummary(
  s: Snapshot,
  url: string,
  subject: string,
): string {
  const ask = `scan a product URL to check its ${subject}.`;
  if (s.noindexSamples.length === 0) {
    return `The sampled product page (${url}) asks search engines not to index it (noindex), so it is not one shoppers find in search; ${ask}`;
  }
  const sampled = [...s.noindexSamples, url];
  const none = sampled.length === 2 ? 'neither' : 'none';
  return `Botside sampled ${sampled.length} product pages on this store (${listText(sampled)}), and each asks search engines not to index it (noindex), so ${none} is one shoppers find in search; ${ask}`;
}

function early(
  status: 'unknown' | 'na',
  summary: string,
): ProductContextResult {
  return { ok: false, outcome: { status, summary } };
}

/** How a summary names the page that holds the product. */
export function productPageName({ page, where }: ProductContext): string {
  return where === 'input'
    ? 'This product page'
    : `The sampled product page (${page.url})`;
}

/* urls */

/**
 * The origins whose URLs robots.txt can judge, the rule collection fetches by: robots.txt
 * governs only its own origin (RFC 9309), so the input `origin`, and the origin the robots.txt
 * request (`robots`, its result) was served from, which a redirect such as apex to www
 * usually moves it to as well. Checks pass `s.input.origin` and `s.records.robots?.result`.
 */
export function judgeableOrigins(
  origin: string,
  robots: FetchResult | undefined,
): string[] {
  const origins = [origin];
  const servedFrom = robots?.ok
    ? URL.parse(robots.finalUrl)?.origin
    : undefined;
  if (servedFrom !== undefined && !origins.includes(servedFrom)) {
    origins.push(servedFrom);
  }
  return origins;
}

/* wording */

/**
 * Items in plain English ("a, b and c", or "a, b or c" after a negation); past `max` items,
 * the rest are counted ("and 2 more").
 */
export function listText(
  items: readonly string[],
  max = Infinity,
  conjunction: 'and' | 'or' = 'and',
): string {
  const shown =
    items.length > max
      ? [...items.slice(0, max), `${items.length - max} more`]
      : items;
  if (shown.length <= 1) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} ${conjunction} ${shown[shown.length - 1]}`;
}

/** A count and its noun: "1 URL", "9,000 URLs". */
export function countText(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? noun : `${noun}s`}`;
}
