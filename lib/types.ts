import type {
  CatalogGapId,
  CheckId,
  FetchId,
  FixId,
  Group,
  Platform,
  SourceId,
} from './ids';

/* shared */
export type Status = 'pass' | 'warn' | 'fail' | 'info' | 'na' | 'unknown';
export type Weight = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type EvidenceLevel = 'required' | 'strong' | 'emerging' | 'unproven';
export interface EvidenceRating {
  level: EvidenceLevel;
  scope: string;
  sourceIds: SourceId[];
}

/* fetch */
export type FetchErrorCode =
  | 'invalid-url'
  | 'blocked-url'
  | 'self-scan'
  | 'dns'
  | 'blocked-address'
  | 'timeout'
  | 'too-many-redirects'
  | 'tls'
  | 'network'
  | 'bad-content-type'
  | 'budget-exceeded'
  | 'robots-disallowed';
export interface FetchOk {
  ok: true;
  finalUrl: string;
  status: number;
  headers: Record<string, string>; // header names lower-cased
  body: string;
  bytes: number;
  truncated: boolean;
  redirects: string[];
  ms: number;
}
export interface FetchFail {
  ok: false;
  code: FetchErrorCode;
  status?: number;
  url?: string; // with robots-disallowed: the URL robots.txt disallowed (a refused redirect hop, or the URL not requested)
  ms: number;
}
export type FetchResult = FetchOk | FetchFail; // FetchOk covers every HTTP status; FetchFail is transport or policy
export interface SafeFetchOptions {
  accept?: string;
  maxBytes?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowUrl?: (url: string) => boolean; // asked about each redirect hop (public URL), never the first URL; false or a throw ends the call as robots-disallowed
  selfOrigins?: readonly string[]; // more origins of Botside itself for this call, beside the fetch's own
}
export type SafeFetch = (
  url: string,
  options?: SafeFetchOptions,
) => Promise<FetchResult>; // never throws
export interface FetchRecord {
  id: FetchId;
  url: string;
  result: FetchResult;
}

/* robots */
export interface RobotsRule {
  type: 'allow' | 'disallow';
  path: string;
}
export interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
  contentSignals: Record<string, string>;
}
export interface RobotsFile {
  groups: RobotsGroup[];
  sitemaps: string[];
}
export type RobotsState = 'ok' | 'absent' | 'unreachable';
export interface RobotsVerdict {
  allowed: boolean;
  group: string | null;
  rule: string | null;
}

/* page */
export interface PageFacts {
  title: string | null;
  metaDescription: string | null;
  og: Record<string, string>; // 'og:title' → value, first occurrence
  metaInBody: string[]; // 'title' | 'description' | 'og:…' found in <body> but not in <head>
  canonical: string | null; // absolute
  lang: string | null;
  robotsDirectives: string[]; // lower-cased, from <meta name="robots|googlebot|bingbot">
  generator: string | null;
  htmlAttrs: Record<string, string>;
  bodyClasses: string[];
  h1: string[];
  headingCount: number;
  landmarks: { main: number; nav: number; header: number; footer: number };
  images: { total: number; withAlt: number };
  formControls: { total: number; labelled: number };
  links: { href: string; text: string }[]; // absolute, at most 500
  scripts: string[]; // absolute src URLs, at most 200
  visibleText: string;
  wordCount: number;
  noscriptText: string;
  appShell: { detected: boolean; root: string | null };
}
export interface JsonLdBlock {
  index: number;
  ok: boolean;
  error: string | null;
  types: string[];
}
export interface JsonLdNode {
  types: string[];
  data: Record<string, unknown>;
}
export interface StructuredData {
  blocks: JsonLdBlock[];
  nodes: JsonLdNode[];
  microdataTypes: string[];
}
export interface OfferFacts {
  type: 'Offer' | 'AggregateOffer';
  price: number | null;
  priceCurrency: string | null;
  availability: string | null;
  hasShippingDetails: boolean;
  hasReturnPolicy: boolean;
}
export interface ProductFacts {
  nodeType: 'Product' | 'ProductGroup';
  name: string | null;
  images: string[];
  description: string | null;
  brand: string | null;
  sku: string | null;
  gtin: string | null;
  mpn: string | null;
  offers: OfferFacts[];
  rating: { value: number | null; count: number | null } | null;
  reviewCount: number;
}
export interface SitemapFacts {
  kind: 'urlset' | 'index' | 'invalid';
  urlCount: number;
  childCount: number;
  hasLastmod: boolean;
}
export interface TextFileFacts {
  state: 'present' | 'absent' | 'unknown';
  hasTitle: boolean;
  linkCount: number;
  bytes: number;
}
export interface UcpFacts {
  state: 'present' | 'absent' | 'unknown';
  valid: boolean;
  version: string | null;
  capabilities: string[];
  transports: string[];
}
export interface MarkdownProbe {
  state: 'supported' | 'unsupported' | 'unknown';
  contentType: string | null;
}

/* detection */
export interface PlatformDetection {
  platform: Platform;
  confidence: 'high' | 'medium' | 'low';
  signals: string[];
  theme: string | null;
  ecommerce: boolean;
  woocommerce: boolean;
  seoPlugin: 'yoast' | 'rankmath' | null;
}
export type SiteType = 'store' | 'site';
export type PageType = 'product' | 'home' | 'other';
export interface WidgetDetection {
  reviewLoaders: { vendor: string; signal: string }[];
}
export interface ChallengeDetection {
  challenged: boolean;
  vendor: string | null;
  signal: string | null;
}

/* snapshot */
export interface PageSnapshot {
  url: string;
  result: FetchResult;
  html: string | null; // in memory only, never cached
  facts: PageFacts | null;
  structured: StructuredData | null;
  product: ProductFacts | null;
  challenge: ChallengeDetection;
}
/** A product page read for the sample: kept as the sample, or not used, and why. */
export interface ProductSampleRead {
  url: string;
  result: FetchResult;
  use: 'sample' | SampleNotUsed;
}
/** Why a product page read for the sample was not kept. */
export type SampleNotUsed = 'passed-over-noindex' | 'not-used-unreadable';
export interface AuditInput {
  raw: string;
  url: string;
  origin: string;
  host: string;
  pathAndQuery: string;
}
export interface Snapshot {
  input: AuditInput;
  fetchedAt: string; // ISO 8601
  records: Partial<Record<FetchId, FetchRecord>>;
  robots: { state: RobotsState; file: RobotsFile | null };
  page: PageSnapshot;
  productPage: PageSnapshot | null; // sampled product page when the input is not one
  noindexSamples: string[]; // product pages passed over for the sample as noindex, in order
  productSampleReads: ProductSampleRead[]; // every product page read for the sample, in order
  sitemap: SitemapFacts | null; // null = could not be determined
  llms: TextFileFacts;
  agentsMd: TextFileFacts | null; // agentsMd is null off Shopify
  ucp: UcpFacts;
  markdown: MarkdownProbe;
  detection: PlatformDetection;
  siteType: SiteType;
  pageType: PageType;
  widgets: WidgetDetection;
  requestCount: number;
  budgetExhausted: boolean;
}
export interface CollectionPlan {
  tasks: Record<FetchId, Promise<FetchRecord | null>>;
  snapshot: Promise<Snapshot>;
}

/* checks */
export interface Detail {
  label: string;
  value: string;
  status?: Status;
}
export interface CheckOutcome {
  status: Status;
  summary: string;
  details?: Detail[];
  page?: 'input' | 'sample-product' | 'site';
  handledByPlatform?: boolean;
  fixIds?: FixId[]; // the applicable subset of the definition's fixIds
  data?: Record<string, unknown>; // JSON-serialisable extras for the report and fix context
}
export interface CheckDefinition {
  id: CheckId;
  group: Group;
  title: string;
  evidence: EvidenceRating;
  weight: Weight;
  fixIds: FixId[];
  run(s: Snapshot): CheckOutcome; // pure and synchronous; never throws
}
export interface CheckResult extends CheckOutcome {
  id: CheckId;
  group: Group;
  title: string;
  evidence: EvidenceRating;
  weight: Weight;
}

/* score */
export interface ScoreResult {
  version: 1;
  assessable: boolean;
  score: number | null;
  capped: boolean;
  reason: string | null;
  groups: { reach: number | null; read: number | null };
  assessed: number;
  total: number;
}

/* fixes */
export interface Snippet {
  kind: 'code' | 'instructions';
  lang: 'liquid' | 'php' | 'json' | 'html' | 'tsx' | 'txt' | 'md';
  filename?: string;
  code: string;
  caveats: string[];
}
export interface Fix {
  id: FixId;
  title: string;
  effort: 'minutes' | 'hour' | 'half-day';
  role: 'owner' | 'developer' | 'content';
  why: string;
  snippets: Partial<Record<Platform, Snippet>>;
}
export interface FixContext {
  platform: Platform;
  origin: string;
  host: string;
  siteName: string | null;
  theme: string | null;
  siteType: SiteType;
  pageType: PageType;
  woocommerce: boolean;
  seoPlugin: 'yoast' | 'rankmath' | null;
  sitemapUrl: string | null;
  robots: {
    hasFile: boolean;
    blockedSearch: string[];
    blockedUser: string[];
    blockedTraining: string[];
    policiesBlocked: boolean;
  };
  indexability: { metaNoindex: boolean; headerNoindex: boolean };
  product: { missingRequired: string[]; missingRecommended: string[] } | null;
  metadata: { missing: string[]; inBodyOnly: string[] };
  reviews: { vendors: string[] };
  appShell: boolean;
  challengeVendor: string | null;
}
export interface FixGenerator {
  id: FixId;
  generate(ctx: FixContext): Fix;
}

/* report */
export type FactState = 'found' | 'jsonld-only' | 'missing' | 'unknown';
export interface BotView {
  excerpt: string;
  truncated: boolean;
  wordCount: number;
  htmlBytes: number;
  facts: { label: string; state: FactState }[];
}
export interface FetchSummary {
  id: FetchId;
  url: string;
  status: number | null;
  code: FetchErrorCode | null;
  ms: number;
  bytes: number | null;
  use?: SampleNotUsed; // a product page read for the sample and not kept; absent otherwise
}
export interface AuditReport {
  reportVersion: 1;
  url: string;
  origin: string;
  host: string;
  fetchedAt: string;
  region: string | null;
  detection: PlatformDetection;
  siteType: SiteType;
  pageType: PageType;
  samplePage: string | null;
  score: ScoreResult;
  checks: CheckResult[];
  botView: BotView;
  fetches: FetchSummary[];
  fixContext: FixContext;
}
export type AuditErrorCode =
  'invalid-url' | 'blocked-url' | 'self-scan' | 'internal';
export type AuditResult =
  | { ok: true; report: AuditReport }
  | { ok: false; error: { code: AuditErrorCode; message: string } };

/* report sections and fixes */
export interface ReportSections {
  fixList: CheckResult[]; // checks outside the Google group that failed or warned, most important first
  google: CheckResult[]; // the Google group, in CHECK_IDS order, whatever the status
  handled: CheckResult[]; // handledByPlatform results outside the Google group
  optional: CheckResult[]; // the remaining `info` results
  passed: CheckResult[]; // the remaining `pass` results
  notAssessed: CheckResult[]; // the remaining `unknown` results
  notApplicable: CheckResult[]; // the remaining `na` results
}
export interface ReportFix {
  fix: Fix;
  checkIds: CheckId[]; // the checks that offer the fix, in section order
}

/* catalog sample (Shopify, user-triggered) */
export type FieldState = 'present' | 'missing' | 'unknown'; // unknown: the field could not be read
export interface CatalogRow {
  // scanned: handle, title and url; `title` is cut at CATALOG.maxTitleChars
  handle: string;
  title: string;
  url: string;
  descriptionWords: number | null; // null: the description could not be read
  images: number | null;
  variants: number | null;
  sku: FieldState;
  vendor: FieldState;
  productType: FieldState;
  barcode: FieldState;
  detail: 'read' | 'not-sampled' | 'unreadable'; // the product's /products/<handle>.js
  gaps: CatalogGapId[]; // rules that a field that was read breaks
  unknown: CatalogGapId[]; // rules that could not be judged for this product
}
export type CatalogFailure =
  | 'invalid-origin'
  | 'robots-unreachable'
  | 'robots-disallowed'
  | 'not-found'
  | 'unreadable'
  | 'budget-exceeded';
export interface CatalogOk {
  ok: true;
  origin: string;
  fetchedAt: string; // ISO 8601
  rows: CatalogRow[];
  atLimit: boolean; // the store listed CATALOG.maxProducts products, so it may have more
  detailsRead: number;
  requestCount: number;
  gapCounts: Record<CatalogGapId, { missing: number; unknown: number }>;
  summary: string;
}
export interface CatalogFail {
  ok: false;
  origin: string;
  fetchedAt: string;
  reason: CatalogFailure;
  summary: string;
}
export type CatalogSample = CatalogOk | CatalogFail;
