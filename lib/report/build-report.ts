import { listedSitemap } from '../audit/collect';
import { pageReadable, type ReadablePage } from '../audit/context';
import {
  PRODUCT_FACT_LABELS,
  type ProductContextResult,
  type ProductFact,
  productFactStates,
  readableProductContext,
  robotsChallenge,
} from '../audit/facts';
import { clip } from '../audit/wording';
import { LIMITS } from '../config';
import { FETCH_IDS, type CheckId } from '../ids';
import type {
  AuditReport,
  BotView,
  CheckResult,
  Detail,
  FetchRecord,
  FetchSummary,
  FixContext,
  PageSnapshot,
  ScoreResult,
  Snapshot,
} from '../types';

// The most of a check's text that a report keeps. Summaries and details quote the scanned
// site, so these caps stop a page from inflating its own report.
const MAX_SUMMARY_CHARS = 300;
const MAX_DETAIL_CHARS = 200;
const MAX_DETAILS = 50;
const MAX_SITE_NAME_CHARS = 100;

const PRODUCT_FACTS = Object.keys(PRODUCT_FACT_LABELS) as ProductFact[];

/**
 * The report users and the API receive. It describes the normalised input URL, never where
 * that URL redirected to, so the report cache can verify it. It holds no page HTML, parsed
 * page or response body: each check keeps its scanned text cut to size and leaves out its
 * `data`, which feeds the fix context.
 */
export function buildReport(
  s: Snapshot,
  results: readonly CheckResult[],
  score: ScoreResult,
  meta: { region: string | null },
): AuditReport {
  return {
    reportVersion: 1,
    url: s.input.url,
    origin: s.input.origin,
    host: s.input.host,
    fetchedAt: s.fetchedAt,
    region: meta.region,
    detection: s.detection,
    siteType: s.siteType,
    pageType: s.pageType,
    samplePage: s.productPage?.url ?? null,
    score,
    checks: results.map(reportedCheck),
    botView: buildBotView(s),
    fetches: fetchSummaries(s),
    fixContext: buildFixContext(s, results),
  };
}

/**
 * What a crawler that runs no JavaScript reads. The excerpt is the visible text of the page
 * the product checks read (a store's product page, sampled or audited), else of the input
 * page, cut at `LIMITS.botViewMaxChars`. Where product facts apply, as `read.key-facts`
 * decides, it lists where a crawler finds each one. A page that could not be read shows no
 * text, and its facts are unknown.
 */
export function buildBotView(s: Snapshot): BotView {
  const context = readableProductContext(s, 'product facts');
  const page = context.ok ? context.page : readable(s.page);
  const text = page?.facts.visibleText ?? '';
  return {
    excerpt: clip(text, LIMITS.botViewMaxChars),
    // clip folds white space and control characters into single spaces, trims and cuts, so
    // the excerpt can be shorter than the text; truncated compares the page's own text.
    truncated: text.length > LIMITS.botViewMaxChars,
    wordCount: page?.facts.wordCount ?? 0,
    htmlBytes: page?.result.bytes ?? 0,
    facts: productFacts(context),
  };
}

/**
 * What the fix generators need to know about the site: the snapshot's detection, and what
 * the checks found, read from their `data`. A check that produced no data leaves its fields
 * empty, and `product` is null when neither product check produced any.
 */
export function buildFixContext(
  s: Snapshot,
  results: readonly CheckResult[],
): FixContext {
  const data = (id: CheckId) => results.find((r) => r.id === id)?.data;
  const robots = data('reach.robots-ai');
  const keyFacts = data('read.key-facts');
  const indexability = data('reach.indexability');
  const listing = data('google.product-listing');
  const recommended = data('google.product-recommended');
  const metadata = data('read.metadata-in-head');
  const reviews = data('read.reviews-visible');
  const { detection } = s;
  return {
    platform: detection.platform,
    origin: s.input.origin,
    host: s.input.host,
    siteName: siteName(s.page),
    theme: detection.theme,
    siteType: s.siteType,
    pageType: s.pageType,
    woocommerce: detection.woocommerce,
    seoPlugin: detection.seoPlugin,
    sitemapUrl: sitemapUrl(s),
    robots: {
      hasFile: s.robots.file !== null,
      blockedSearch: texts(robots, 'blockedSearch'),
      blockedUser: texts(robots, 'blockedUser'),
      blockedTraining: texts(robots, 'blockedTraining'),
      policiesBlocked: flag(keyFacts, 'policiesBlocked'),
    },
    indexability: {
      metaNoindex: flag(indexability, 'metaNoindex'),
      headerNoindex: flag(indexability, 'headerNoindex'),
    },
    product:
      listing === undefined && recommended === undefined
        ? null
        : {
            missingRequired: texts(listing, 'missingRequired'),
            missingRecommended: texts(recommended, 'missingRecommended'),
          },
    metadata: {
      missing: texts(metadata, 'missing'),
      inBodyOnly: texts(metadata, 'inBodyOnly'),
    },
    reviews: { vendors: texts(reviews, 'vendors') },
    // read.raw-text fails only for an empty app shell.
    appShell: results.find((r) => r.id === 'read.raw-text')?.status === 'fail',
    // A challenge that answered for robots.txt kept Botside from the page, so it names none.
    challengeVendor:
      s.page.challenge.vendor ?? robotsChallenge(s)?.vendor ?? null,
  };
}

/* checks */

/**
 * A check as the report keeps it, field by field: its summary and details cut to size, at
 * most `MAX_DETAILS` details, and no `data`. The evidence is copied, so a report that is
 * changed cannot change the check's definition.
 */
function reportedCheck(result: CheckResult): CheckResult {
  const { id, group, title, evidence, weight, status, summary } = result;
  const { details, page, handledByPlatform, fixIds } = result;
  return {
    id,
    group,
    title,
    evidence: { ...evidence, sourceIds: [...evidence.sourceIds] },
    weight,
    status,
    summary: clip(summary, MAX_SUMMARY_CHARS),
    ...(details === undefined
      ? {}
      : { details: details.slice(0, MAX_DETAILS).map(reportedDetail) }),
    ...(page === undefined ? {} : { page }),
    ...(handledByPlatform === undefined ? {} : { handledByPlatform }),
    ...(fixIds === undefined ? {} : { fixIds: [...fixIds] }),
  };
}

function reportedDetail({ label, value, status }: Detail): Detail {
  return {
    label: clip(label, MAX_DETAIL_CHARS),
    value: clip(value, MAX_DETAIL_CHARS),
    ...(status === undefined ? {} : { status }),
  };
}

/* bot view */

/** `page` when the checks can read it, else null. */
function readable(page: PageSnapshot): ReadablePage | null {
  return pageReadable(page) ? page : null;
}

/**
 * The product facts as chips: none for a site that sells nothing, else the four facts, each
 * where a crawler finds it, or unknown when there is no readable product page.
 */
function productFacts(context: ProductContextResult): BotView['facts'] {
  if (!context.ok && context.outcome.status === 'na') return [];
  const states = context.ok ? productFactStates(context.page) : null;
  return PRODUCT_FACTS.map((fact) => ({
    label: PRODUCT_FACT_LABELS[fact],
    state: states?.[fact] ?? 'unknown',
  }));
}

/* fetches */

/**
 * One row per fetch, in `FETCH_IDS` order: the snapshot keeps records as they completed. A
 * product page read for the sample and not kept gets a row of its own, marked by `use`.
 */
function fetchSummaries(s: Snapshot): FetchSummary[] {
  return FETCH_IDS.flatMap((id) => {
    const record = s.records[id];
    if (record === undefined) return [];
    if (id !== 'productPage' || s.productSampleReads.length < 2) {
      return [fetchSummary(record)];
    }
    // Every product page read for the sample, in order: the one kept is the record.
    return s.productSampleReads.map(({ url, result, use }) =>
      use === 'sample'
        ? fetchSummary(record)
        : { ...fetchSummary({ id, url, result }), use },
    );
  });
}

/** One fetch as a report shows it: what was asked and how it ended, never its body or headers. */
export function fetchSummary({ id, url, result }: FetchRecord): FetchSummary {
  return result.ok
    ? {
        id,
        url,
        status: result.status,
        code: null,
        ms: result.ms,
        bytes: result.bytes,
      }
    : {
        id,
        url,
        status: result.status ?? null,
        code: result.code,
        ms: result.ms,
        bytes: null,
      };
}

/* fix context */

type CheckData = CheckResult['data'];

/** The strings in a check's `data[key]`, or none. */
function texts(data: CheckData, key: string): string[] {
  const value = data?.[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function flag(data: CheckData, key: string): boolean {
  return data?.[key] === true;
}

/** The input page's `og:site_name`, cut to size, or null. */
function siteName(page: PageSnapshot): string | null {
  const name: string | undefined = page.facts?.og['og:site_name'];
  return name === undefined ? null : clip(name, MAX_SITE_NAME_CHARS) || null;
}

/**
 * The sitemap a `Sitemap:` line should name: the one collection read, when it lists URLs or
 * sitemaps (as `reach.sitemap` passes it), at the URL collection asked for; else the first
 * line of robots.txt that the URL policy accepts, normalised; else null. So it is always a
 * full URL Botside could fetch, never a relative or cut one.
 */
function sitemapUrl(s: Snapshot): string | null {
  const read = s.records.sitemap;
  const { sitemap } = s;
  const listsEntries =
    sitemap !== null &&
    ((sitemap.kind === 'urlset' && sitemap.urlCount > 0) ||
      (sitemap.kind === 'index' && sitemap.childCount > 0));
  return read !== undefined && listsEntries
    ? read.url
    : listedSitemap(s.robots.file);
}
