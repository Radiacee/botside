import { checkUrl } from './fetch/url-policy';
import { CHECK_IDS, type CheckId, type Platform } from './ids';
import type { CatalogNotice, CatalogSortKey } from './report/view-types';

/** Every page of Botside: its path, title and description. */
// prettier-ignore
export const PAGES = {
  home:        { path: '/',                      title: 'Botside: see your site from the bot side', description: 'Paste a URL. Botside fetches the page the way an AI crawler that runs no JavaScript does, shows what it receives, and gives you fix code for your platform.' },
  report:      { path: '/report',                title: 'AI-readiness report', description: 'What an AI crawler that runs no JavaScript receives from a page, with evidence-rated checks and fix code.' },
  methodology: { path: '/methodology',           title: 'Methodology', description: 'How Botside fetches a page, what each evidence stamp means, how the score is calculated and what the method cannot see.' },
  tools:       { path: '/tools',                 title: 'Tools', description: 'Two generators from the Botside fix kit: a robots.txt for AI crawlers and Product structured data, for five platforms.' },
  toolRobots:  { path: '/tools/ai-robots-txt',   title: 'robots.txt for AI crawlers', description: 'Generate robots.txt rules that let AI search crawlers in, with an optional opt-out from AI training, for Shopify, WordPress, Webflow, Next.js or plain HTML.' },
  toolProduct: { path: '/tools/product-json-ld', title: 'Product JSON-LD', description: 'Generate Product structured data with the properties Google requires and recommends for merchant listings, for your platform.' },
  about:       { path: '/about',                 title: 'About', description: 'Why Botside exists, who builds it and how it is built.' },
  bot:         { path: '/bot',                   title: 'BotsideBot', description: 'What BotsideBot is, what it fetches, the limits it keeps and how to block it.' },
  privacy:     { path: '/privacy',               title: 'Privacy', description: 'What Botside fetches, what it caches and for how long, and what it does with addresses.' },
  styleguide:  { path: '/styleguide',            title: 'Style guide', description: 'Every Botside interface part in every state, gathered on one page for review.' },
} as const;
export type PageId = keyof typeof PAGES;
export const HEADER_NAV: readonly PageId[] = ['methodology', 'tools', 'about'];
export const FOOTER_NAV: readonly PageId[] = [
  'methodology',
  'tools',
  'bot',
  'privacy',
  'about',
];
export const SAMPLE_SLUGS = [
  'shopify-store',
  'webflow-site',
  'wordpress-store',
] as const;
export type SampleSlug = (typeof SAMPLE_SLUGS)[number];

// Pages that are not for search engines: the report reads its query, the style guide is for review.
const NOT_INDEXED: readonly PageId[] = ['report', 'styleguide'];

/** The documentation page of a check: '/checks/reach.fetch'. */
export function checkPath(id: CheckId): string {
  return `/checks/${id}`;
}

/** A sample report, on another platform's fixes when one is given: '/report/sample/shopify-store/wordpress'. */
export function samplePath(
  slug: SampleSlug,
  platform?: Platform | null,
): string {
  const base = `/report/sample/${slug}`;
  return platform ? `${base}/${platform}` : base;
}

/** The report page of a URL, with the options in a fixed order; a null option adds nothing. */
export function reportPath(
  url: string,
  options: {
    platform?: Platform | null;
    rescan?: boolean;
    catalog?: CatalogNotice | null;
    sort?: CatalogSortKey | null;
    hash?: string;
  } = {},
): string {
  const query = new URLSearchParams({ url });
  if (options.platform) query.set('platform', options.platform);
  if (options.rescan) query.set('rescan', '1');
  if (options.catalog) query.set('catalog', options.catalog);
  if (options.sort) query.set('sort', options.sort);
  const hash = options.hash ? `#${options.hash}` : '';
  return `${PAGES.report.path}?${query.toString()}${hash}`;
}

/** The Markdown export of a cached report: '/api/export?url=…[&platform=…]'. */
export function exportPath(url: string, platform?: Platform | null): string {
  const query = new URLSearchParams({ url });
  if (platform) query.set('platform', platform);
  return `/api/export?${query.toString()}`;
}

/** The CSV of a cached product data sample: '/api/catalog?url=…'. */
export function catalogCsvPath(url: string): string {
  return `/api/catalog?${new URLSearchParams({ url }).toString()}`;
}

/** Every path search engines may index: the pages, the check pages and the sample reports. */
export function indexablePaths(): string[] {
  const pages = (Object.keys(PAGES) as PageId[])
    .filter((id) => !NOT_INDEXED.includes(id))
    .map((id) => PAGES[id].path);
  return [
    ...pages,
    ...CHECK_IDS.map(checkPath),
    ...SAMPLE_SLUGS.map((slug) => samplePath(slug)),
  ];
}

/** The URL, normalised, when `checkUrl` accepts it as a public http(s) address; else null. */
export function safeHref(url: string | null): string | null {
  if (url === null) return null;
  const verdict = checkUrl(url);
  return verdict.ok ? verdict.normalized : null;
}
