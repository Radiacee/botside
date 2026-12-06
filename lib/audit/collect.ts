import { LIMITS } from '../config';
import { detectChallenge } from '../detect/challenge';
import { UNKNOWN_DETECTION, detectPlatform } from '../detect/platform';
import { PRODUCT_PATH_RE, detectSiteType } from '../detect/site-type';
import { detectWidgets } from '../detect/widgets';
import { type Budget, withBudget } from '../fetch/budget';
import { checkUrl } from '../fetch/url-policy';
import { FETCH_IDS, type FetchId } from '../ids';
import { auxFileResponse } from '../parse/aux-file';
import { parsePage } from '../parse/html';
import { extractProduct, extractStructuredData } from '../parse/jsonld';
import { markdownFromFetch, textFileFromFetch } from '../parse/llms';
import { isAllowed, robotsFromFetch } from '../parse/robots';
import { sitemapFromFetch } from '../parse/sitemap';
import { looksLikeHtml } from '../parse/sniff';
import { ucpFromFetch } from '../parse/ucp';
import { BOT_TOKEN } from '../site';
import type {
  AuditInput,
  CollectionPlan,
  FetchFail,
  FetchRecord,
  FetchResult,
  PageSnapshot,
  RobotsFile,
  SafeFetch,
  SafeFetchOptions,
  Snapshot,
} from '../types';

export interface CollectDeps {
  fetch: SafeFetch;
  now?: () => Date; // the clock for `fetchedAt`; default `new Date()`
  limits?: { maxRequests: number; totalBudgetMs: number }; // default `LIMITS`
}

type Settle = (id: FetchId, record: FetchRecord | null) => void;
type Classification = Pick<
  Snapshot,
  'detection' | 'siteType' | 'pageType' | 'widgets'
>;

/** What gathering has found so far: kept as it goes, so that a failure loses none of it. */
interface Found {
  records: Snapshot['records'];
  robots?: Snapshot['robots'];
  page?: PageSnapshot;
  classification?: Classification;
}

/** One collection, as gathering and, if it fails, the partial snapshot see it. */
interface Collection {
  input: AuditInput;
  fetchedAt: string;
  budget: Budget;
  found: Found;
  settle: Settle;
}

const AUX_FILE: SafeFetchOptions = { maxBytes: LIMITS.maxAuxBytes };
const PAGE: SafeFetchOptions = { maxBytes: LIMITS.maxHtmlBytes };
const MARKDOWN_PROBE: SafeFetchOptions = { ...PAGE, accept: 'text/markdown' };
// The longest delay a timer can hold, about 24.8 days.
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Visits the audited site as BotsideBot: robots.txt first, then only what it allows. Then
 * the page, and after detection the site's auxiliary files, the page again as Markdown and,
 * for a store whose input is not a product page, one sample product page, at most
 * `LIMITS.fetchConcurrency` fetches at a time. Every fetch counts against one request and
 * time budget (`deps.limits`); the time budget is a deadline from the start, which cuts
 * short any fetch still running. A URL that robots.txt disallows is never requested, redirect
 * hops included, and one refused before its fetch does not count. robots.txt governs only
 * its own origins (the input's, and the one it was served from), so a URL on another origin,
 * where a redirect or the listed sitemap can lead, is not its to refuse; the Markdown probe
 * and a linked product sample are asked for only where it governs. Each task resolves with
 * its record as soon as that is known, or with null when the fetch does not apply to this
 * site.
 * Collection never fails as a whole: every failure is data in the snapshot, and no promise
 * in the plan rejects, even when a collaborator breaks its contract. A fetch that throws
 * counts as a network failure, and if gathering fails all the same, the snapshot holds what
 * was found until then and every task still pending resolves null.
 */
export function collect(input: AuditInput, deps: CollectDeps): CollectionPlan {
  const fetchedAt = (deps.now?.() ?? new Date()).toISOString();
  const resolvers = {} as Record<FetchId, (record: FetchRecord | null) => void>;
  const tasks = {} as Record<FetchId, Promise<FetchRecord | null>>;
  for (const id of FETCH_IDS) {
    tasks[id] = new Promise((resolve) => {
      resolvers[id] = resolve;
    });
  }
  const limits = deps.limits ?? LIMITS;
  const deadline = deadlineAfter(limits.totalBudgetMs);
  const collection: Collection = {
    input,
    fetchedAt,
    budget: withBudget(
      withinDeadline(neverThrowing(deps.fetch), deadline),
      limits,
    ),
    found: { records: {} },
    settle: (id, record) => resolvers[id](record),
  };
  const snapshot = gather(collection)
    .catch(() => partialSnapshot(collection))
    .finally(() => {
      // A task that gathering never reached did not happen: it resolves null. Settling one
      // twice changes nothing, so the tasks it did reach keep their records.
      for (const id of FETCH_IDS) resolvers[id](null);
    });
  return { tasks, snapshot };
}

/** A page that was not read: its fetch result and bot-challenge verdict, and nothing else. */
export function emptyPage(url: string, result: FetchResult): PageSnapshot {
  return {
    url,
    result,
    html: null,
    facts: null,
    structured: null,
    product: null,
    challenge: detectChallenge(result),
  };
}

async function gather(collection: Collection): Promise<Snapshot> {
  const { input, budget, found, settle } = collection;
  const { records } = found;
  const inSlot = concurrencyLimit(LIMITS.fetchConcurrency);

  const request = (url: string, options: SafeFetchOptions) =>
    inSlot(() => budget.fetch(url, options));
  const save = (id: FetchId, url: string, result: FetchResult) => {
    const record: FetchRecord = { id, url, result };
    records[id] = record;
    settle(id, record);
    return record;
  };
  const skip = (id: FetchId): null => {
    settle(id, null);
    return null;
  };

  // robots.txt comes first, and is always allowed (RFC 9309 §2.2.2).
  const robotsUrl = `${input.origin}/robots.txt`;
  const robotsRecord = save(
    'robots',
    robotsUrl,
    await request(robotsUrl, AUX_FILE),
  );
  const robots = robotsFromFetch(robotsRecord.result);
  found.robots = robots;
  const judgeable = judgeableOrigins(input, robotsRecord.result);
  const allowed = robotsGate(robots, judgeable);

  // robots.txt judges every URL a fetch would request: the first here, and each redirect hop
  // in the fetch itself, which ends at the first hop it disallows without requesting it.
  const requestIfAllowed = async (url: string, options: SafeFetchOptions) =>
    allowed(url)
      ? request(url, { ...options, allowUrl: allowed })
      : disallowed(url);

  const fetchFile = async (
    id: FetchId,
    url: string,
    options: SafeFetchOptions,
  ) => save(id, url, await requestIfAllowed(url, options));

  // A page refused at a redirect hop went as far as that hop, which the refusal names, so it
  // stands for the final URL. A fetch that does not ask about its hops may still end at a
  // URL robots.txt disallows: a page that ends there is not read either.
  const fetchPage = async (id: 'page' | 'productPage', url: string) => {
    const fetched = await requestIfAllowed(url, PAGE);
    const finalUrl = fetched.ok ? fetched.finalUrl : (fetched.url ?? url);
    const result =
      fetched.ok && !allowed(finalUrl)
        ? disallowed(finalUrl, fetched.ms)
        : fetched;
    save(id, url, result);
    return { page: readPage(url, result), finalUrl };
  };

  const { page, finalUrl } = await fetchPage('page', input.url);
  found.page = page;
  const classification = classify(page, finalUrl);
  found.classification = classification;
  const shopify = classification.detection.platform === 'shopify';
  const store = classification.siteType === 'store';
  // The Markdown probe and a linked product sample go to the page's final origin, so they are
  // asked for only where robots.txt can judge them.
  const endsJudgeable = judgeable.has(URL.parse(finalUrl)?.origin ?? '');

  const sampleProductPage = async (): Promise<PageSnapshot | null> => {
    if (!store || classification.pageType === 'product') {
      skip('productsJson');
      return skip('productPage');
    }
    let url: string | null;
    if (shopify) {
      const { result } = await fetchFile(
        'productsJson',
        `${input.origin}/products.json?limit=5`,
        AUX_FILE,
      );
      url = shopifyProductUrl(result, input.origin);
    } else {
      skip('productsJson');
      url = endsJudgeable ? linkedProductUrl(page, finalUrl) : null;
    }
    if (url === null) return skip('productPage');
    return (await fetchPage('productPage', url)).page;
  };

  // The sample starts first: it is the only chain of two fetches. The Markdown probe asks
  // for the page where it ended, so a redirect is not followed twice.
  const [productPage, sitemap, llms, agentsMd, ucp, markdown] =
    await Promise.all([
      sampleProductPage(),
      fetchFile(
        'sitemap',
        listedSitemap(robots.file) ?? `${input.origin}/sitemap.xml`,
        AUX_FILE,
      ),
      fetchFile('llms', `${input.origin}/llms.txt`, AUX_FILE),
      shopify
        ? fetchFile('agentsMd', `${input.origin}/agents.md`, AUX_FILE)
        : skip('agentsMd'),
      store
        ? fetchFile('ucp', `${input.origin}/.well-known/ucp`, AUX_FILE)
        : skip('ucp'),
      endsJudgeable
        ? fetchFile('markdown', finalUrl, MARKDOWN_PROBE)
        : skip('markdown'),
    ]);

  return {
    input,
    fetchedAt: collection.fetchedAt,
    records,
    robots,
    page,
    productPage,
    sitemap: sitemapFromFetch(sitemap.result),
    llms: textFileFromFetch(llms.result),
    agentsMd: agentsMd === null ? null : textFileFromFetch(agentsMd.result),
    ucp: ucpFromFetch(ucp?.result ?? null),
    markdown: markdownFromFetch(markdown?.result ?? null),
    ...classification,
    requestCount: budget.count(),
    budgetExhausted: Object.values(records).some(refusedByBudget),
  };
}

/**
 * The snapshot of a collection whose gathering failed, which only a collaborator that breaks
 * its contract can cause: the records fetched until then, the robots.txt verdict, the page and
 * its classification when they were reached, and every other field as could not be
 * determined. A page not reached counts as not fetched. It reads no response, so it cannot
 * fail the same way; fetches still running are left out.
 */
function partialSnapshot({
  input,
  fetchedAt,
  budget,
  found,
}: Collection): Snapshot {
  const records = { ...found.records };
  return {
    input,
    fetchedAt,
    records,
    robots: found.robots ?? { state: 'unreachable', file: null },
    page:
      found.page ?? emptyPage(input.url, { ok: false, code: 'network', ms: 0 }),
    productPage: null,
    sitemap: sitemapFromFetch(null),
    llms: textFileFromFetch(null),
    agentsMd: null,
    ucp: ucpFromFetch(null),
    markdown: markdownFromFetch(null),
    ...(found.classification ?? unclassified()),
    requestCount: budget.count(),
    budgetExhausted: Object.values(records).some(refusedByBudget),
  };
}

/**
 * `fetch` as the SafeFetch contract has it, never throwing: a throw or a rejection becomes a
 * network failure, so one broken call cannot fail the collection.
 */
function neverThrowing(fetch: SafeFetch): SafeFetch {
  return async (url, options) => {
    const started = Date.now();
    try {
      return await fetch(url, options);
    } catch {
      return { ok: false, code: 'network', ms: Date.now() - started };
    }
  };
}

/**
 * `fetch` held to the collection's deadline, which every call gets as its signal. A fetch the
 * deadline cut short ends as `budget-exceeded`: the audit ran out of time, not the site.
 */
function withinDeadline(fetch: SafeFetch, deadline: AbortSignal): SafeFetch {
  return async (url, options) => {
    const result = await fetch(url, { ...options, signal: deadline });
    return !result.ok && result.code === 'timeout' && deadline.aborted
      ? { ...result, code: 'budget-exceeded' }
      : result;
  };
}

/**
 * A signal that aborts `ms` from now. A fractional budget is rounded up and a negative one
 * aborts at once; one that is not finite, or longer than a timer can hold, sets no deadline
 * in practice. AbortSignal.timeout throws for all of these as they are.
 */
function deadlineAfter(ms: number): AbortSignal {
  const delay = Number.isFinite(ms)
    ? Math.min(Math.max(Math.ceil(ms), 0), MAX_TIMER_MS)
    : MAX_TIMER_MS;
  return AbortSignal.timeout(delay);
}

/**
 * The origins whose URLs robots.txt can judge, since it governs only its own (RFC 9309): the
 * input origin, and the origin it was served from, which a redirect such as apex to www
 * usually moves it to as well.
 */
function judgeableOrigins(
  input: AuditInput,
  robots: FetchResult,
): ReadonlySet<string> {
  const origins = new Set([input.origin]);
  const servedFrom = robots.ok ? URL.parse(robots.finalUrl)?.origin : undefined;
  if (servedFrom !== undefined) origins.add(servedFrom);
  return origins;
}

/**
 * Whether robots.txt lets BotsideBot fetch a URL. On a judgeable origin it decides by path
 * and query, by BotsideBot's own group, else `*` (RFC 9309): without a robots.txt everything
 * is allowed there, and an unreachable one disallows everything there. A URL on any other
 * origin is not its to judge, so it is allowed.
 */
function robotsGate(
  { state, file }: Snapshot['robots'],
  judgeable: ReadonlySet<string>,
) {
  return (url: string): boolean => {
    const target = URL.parse(url);
    // A URL that does not parse is left to the fetch, which refuses it as `invalid-url`.
    if (target === null || !judgeable.has(target.origin)) return true;
    return (
      state !== 'unreachable' &&
      isAllowed(file, BOT_TOKEN, `${target.pathname}${target.search}`).allowed
    );
  };
}

/**
 * A fetch that robots.txt disallows, naming the URL it disallowed: never sent (`ms` 0), or,
 * when a fetch that did not ask about its hops ended there, not read.
 */
function disallowed(url: string, ms = 0): FetchFail {
  return { ok: false, code: 'robots-disallowed', url, ms };
}

// A record from a fetch that broke its contract may hold no result at all.
function refusedByBudget(record: FetchRecord | undefined): boolean {
  const result: FetchResult | undefined = record?.result;
  return result?.ok === false && result.code === 'budget-exceeded';
}

/**
 * The page as a crawler that runs no JavaScript reads it: a 2xx HTML response that is not a
 * bot challenge, parsed at its final URL. Any other response is not read.
 */
function readPage(url: string, result: FetchResult): PageSnapshot {
  const unread = emptyPage(url, result);
  if (
    !result.ok ||
    result.status < 200 ||
    result.status >= 300 ||
    unread.challenge.challenged ||
    !looksLikeHtml(result.body, result.headers['content-type'])
  ) {
    return unread;
  }
  const structured = extractStructuredData(result.body);
  return {
    ...unread,
    html: result.body,
    facts: parsePage(result.body, result.finalUrl),
    structured,
    product: extractProduct(structured, result.finalUrl),
  };
}

/**
 * What the page tells about the site, read at `url`: its final URL, or the requested URL
 * when no response came. When the page could not be read, only that URL is known: no
 * platform, no sign of a store, and the page type its path suggests (classified as an empty
 * page there).
 */
function classify(page: PageSnapshot, url: string): Classification {
  const { result, html, facts, structured } = page;
  if (result.ok && html !== null && facts !== null && structured !== null) {
    const detection = detectPlatform({ html, headers: result.headers, facts });
    return {
      detection,
      ...detectSiteType({ detection, facts, structured, url }),
      widgets: detectWidgets({ html, facts }),
    };
  }
  const blank = unclassified();
  return {
    ...blank,
    ...detectSiteType({
      detection: blank.detection,
      facts: parsePage('', url),
      structured: { blocks: [], nodes: [], microdataTypes: [] },
      url,
    }),
  };
}

/** A site nothing is known about: no platform, no sign of a store, no review widgets. */
function unclassified(): Classification {
  return {
    detection: { ...UNKNOWN_DETECTION, signals: [] },
    siteType: 'site',
    pageType: 'other',
    widgets: { reviewLoaders: [] },
  };
}

/**
 * The first sitemap robots.txt lists that the URL policy lets a fetch request, normalised,
 * or null; collection asks for it, else for /sitemap.xml. It may be on any host: the
 * sitemaps protocol accepts one robots.txt lists on another host, such as a CDN or the other
 * half of an apex and www pair. A `Sitemap:` line must hold a full URL (crawlers ignore any
 * other), so a relative, over-long or blocked one gives way to the next.
 */
export function listedSitemap(file: RobotsFile | null): string | null {
  for (const listed of file?.sitemaps ?? []) {
    const verdict = checkUrl(listed);
    if (verdict.ok) return verdict.normalized;
  }
  return null;
}

/**
 * The product page of the first product that Shopify's `/products.json` lists. A handle
 * that is not well-formed text (a lone surrogate) cannot be put in a URL.
 */
function shopifyProductUrl(result: FetchResult, origin: string): string | null {
  const response = auxFileResponse(result);
  if (typeof response === 'string') return null;
  const products = property(parseJson(response.body), 'products');
  const handle = property(
    Array.isArray(products) ? products[0] : undefined,
    'handle',
  );
  return typeof handle === 'string' && handle.isWellFormed()
    ? productUrl(`/products/${encodeURIComponent(handle)}`, origin)
    : null;
}

/** The first link on the page to a product page on the page's own origin. */
function linkedProductUrl(page: PageSnapshot, pageUrl: string): string | null {
  for (const { href } of page.facts?.links ?? []) {
    const url = productUrl(href, pageUrl);
    if (url !== null) return url;
  }
  return null;
}

/**
 * `href`, resolved against `base`, when it is a product page (`PRODUCT_PATH_RE`) on the
 * origin of `base` that the URL policy lets the fetch request, normalised as the fetch
 * requests it (no fragment or tracking parameters); otherwise null.
 */
function productUrl(href: string, base: string): string | null {
  const url = URL.parse(href, base);
  if (
    url === null ||
    url.origin !== URL.parse(base)?.origin ||
    !PRODUCT_PATH_RE.test(url.pathname)
  ) {
    return null;
  }
  const verdict = checkUrl(url);
  return verdict.ok ? verdict.normalized : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function property(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

/**
 * Runs tasks with at most `max` in flight; the others wait in the order they came. A
 * finishing task hands its slot straight to the next one, so none can jump the queue.
 */
function concurrencyLimit(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
