import { CHECKS } from './audit/registry';
import { OWN_SITE } from './config';
import {
  API_PATHS,
  PAGES,
  SAMPLE_SLUGS,
  checkPath,
  indexablePaths,
  samplePath,
  type PageId,
  type SampleSlug,
} from './pages';
import { EVIDENCE_LABELS } from './report/labels';

/**
 * Botside's own agent-facing files as plain data: `app/robots.ts`, `app/sitemap.ts` and
 * `app/llms.txt/route.ts` only hand these to Next.js.
 */

/**
 * Botside's robots.txt: every crawler may read every page, `/api/` stays out. `/report` is not
 * disallowed, so crawlers can read its `noindex`. The Content-Signal line is the owner's
 * choice, made in one place: `OWN_SITE.contentSignal` in `lib/config.ts`.
 */
export function robotsFile(site: string): {
  rules: {
    userAgent: string;
    allow: string;
    disallow: string[];
    other: Record<string, string>;
  }[];
  sitemap: string;
} {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/'],
        other: { 'Content-Signal': OWN_SITE.contentSignal },
      },
    ],
    sitemap: `${site}/sitemap.xml`,
  };
}

/** One sitemap entry per indexable path. */
export function sitemapEntries(
  site: string,
  lastModified: Date,
): { url: string; lastModified: Date }[] {
  return indexablePaths().map((path) => ({
    url: absolute(site, path),
    lastModified,
  }));
}

const SUMMARY =
  'Botside fetches a web page the way an AI crawler that runs no JavaScript does, shows what the crawler receives, rates each finding by the strength of its evidence and gives fix code for Shopify, WordPress, Webflow, Next.js and plain HTML.';

const SAMPLE_TITLES: Record<SampleSlug, string> = {
  'shopify-store': 'Sample report: a Shopify store',
  'webflow-site': 'Sample report: a Webflow site',
  'wordpress-store': 'Sample report: a WordPress store',
};

const HOW_IT_WORKS: readonly PageId[] = [
  'methodology',
  'bot',
  'privacy',
  'about',
];

/** Botside's llms.txt: a title, a summary and four lists of absolute links. LF only. */
export function llmsTxt(site: string): string {
  const link = (title: string, path: string, note?: string) =>
    `- [${title}](${absolute(site, path)})${note === undefined ? '' : `: ${note}`}`;
  const lines = [
    '# Botside',
    '',
    `> ${SUMMARY}`,
    '',
    '## Use',
    '',
    link('Scan a page', PAGES.home.path, PAGES.home.description),
    ...SAMPLE_SLUGS.map((slug) => link(SAMPLE_TITLES[slug], samplePath(slug))),
    link(
      PAGES.toolRobots.title,
      PAGES.toolRobots.path,
      PAGES.toolRobots.description,
    ),
    link(
      PAGES.toolProduct.title,
      PAGES.toolProduct.path,
      PAGES.toolProduct.description,
    ),
    '',
    '## How it works',
    '',
    ...HOW_IT_WORKS.map((id) =>
      link(PAGES[id].title, PAGES[id].path, PAGES[id].description),
    ),
    '',
    '## For developers and agents',
    '',
    // The endpoint is named as text: a GET of it answers 405, and robots.txt keeps crawlers out of /api/.
    link(
      PAGES.developers.title,
      PAGES.developers.path,
      `The JSON API and the MCP endpoint for scripts and AI coding agents. The MCP endpoint is ${absolute(site, API_PATHS.mcp)}.`,
    ),
    '',
    '## Checks',
    '',
    ...CHECKS.map((check) =>
      link(
        check.title,
        checkPath(check.id),
        `${EVIDENCE_LABELS[check.evidence.level]}, ${check.evidence.scope}`,
      ),
    ),
  ];
  return `${lines.join('\n')}\n`;
}

// '/' is the site itself, so the landing page reads 'https://botside.example/'.
function absolute(site: string, path: string): string {
  return `${site}${path}`;
}
