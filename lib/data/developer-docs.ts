import type { ToolName } from '../agents/spec';

/*
 * The tables of the developers page: what a report holds, the errors of the API and what each
 * tool returns. Each row is checked against the code by lib/data/developer-docs.test.ts.
 */

/** The parts of a report: each field a path into it, where `[]` reads "each entry". */
export const REPORT_FIELDS: readonly {
  fields: readonly string[];
  holds: string;
  fromSite: boolean;
}[] = [
  {
    fields: ['reportVersion'],
    holds: 'The version of this format.',
    fromSite: false,
  },
  {
    fields: ['url', 'origin', 'host'],
    holds:
      'The address that was audited, normalised, with its origin and its host.',
    fromSite: false,
  },
  {
    fields: ['fetchedAt', 'region'],
    holds:
      'When the scan ran, as an ISO 8601 time, and the region it ran in where the host names one.',
    fromSite: false,
  },
  {
    fields: ['detection'],
    holds:
      'The detected platform, its confidence and the signals behind it; whether the platform runs a store (ecommerce), WooCommerce in particular (woocommerce); and the SEO plugin, Yoast or Rank Math, that signs the HTML of a WordPress page, where one does (seoPlugin).',
    fromSite: false,
  },
  {
    fields: ['detection.theme'],
    holds: "The theme's name, where the page states one.",
    fromSite: true,
  },
  {
    fields: ['siteType', 'pageType'],
    holds:
      'Whether the site looks like a store, and whether the page is a product page, a home page or neither.',
    fromSite: false,
  },
  {
    fields: ['samplePage'],
    holds:
      'The product page Botside sampled, when the audited page is not one.',
    fromSite: true,
  },
  {
    fields: ['score'],
    holds:
      'The score for Reach and Read with its two parts, or why there is none, and how many checks were assessed.',
    fromSite: false,
  },
  {
    fields: ['checks[]'],
    holds:
      'Each check: its id, group, title, status, evidence and weight; where it was checked, where the check says (page: the audited page, a sampled product page or the site); whether the platform handles it (handledByPlatform); and the ids of the fixes it offers.',
    fromSite: false,
  },
  {
    fields: ['checks[].summary'],
    holds: 'One sentence about this site.',
    fromSite: true,
  },
  {
    fields: ['checks[].details'],
    holds: 'What the check found, as labels and values.',
    fromSite: true,
  },
  {
    fields: ['botView'],
    holds:
      'How many words and bytes the page held, whether its text was cut short for the excerpt (truncated), and where each product fact was found.',
    fromSite: false,
  },
  {
    fields: ['botView.excerpt'],
    holds:
      "The start of the page's visible text, as a crawler that runs no JavaScript receives it.",
    fromSite: true,
  },
  {
    fields: ['fetches[]'],
    holds: 'Every fetch of the scan: which file, its status, time and size.',
    fromSite: false,
  },
  {
    fields: ['fetches[].url'],
    holds: 'The address of a fetch.',
    fromSite: true,
  },
  {
    fields: ['fixContext'],
    holds:
      "What the fix kit needs to know about the site, such as its name and its sitemap's address.",
    fromSite: true,
  },
];

/** The errors of `POST /api/audit`, by status. */
export const API_ERRORS: readonly {
  status: number;
  code: string;
  when: string;
}[] = [
  {
    status: 400,
    code: 'invalid-request',
    when: 'The body is not a JSON object with a url string.',
  },
  {
    status: 400,
    code: 'invalid-url',
    when: 'The address is not a URL Botside can fetch.',
  },
  {
    status: 400,
    code: 'blocked-url',
    when: 'The address is not a public http or https address on its default port, or it holds a user name or password.',
  },
  {
    status: 400,
    code: 'self-scan',
    when: "The address is one of Botside's own report pages or API routes, or BotsideBot sent the request.",
  },
  {
    status: 403,
    code: 'cross-site',
    when: 'A browser sent the request from another site.',
  },
  {
    status: 405,
    code: 'method-not-allowed',
    when: 'The method is not POST.',
  },
  { status: 413, code: 'invalid-request', when: 'The body is too large.' },
  {
    status: 415,
    code: 'invalid-request',
    when: 'The body is not application/json.',
  },
  {
    status: 429,
    code: 'rate-limited',
    when: 'The caller or the site is over its limit; Retry-After says how long to wait.',
  },
  {
    status: 500,
    code: 'internal',
    when: 'The audit could not be completed.',
  },
  {
    status: 503,
    code: 'busy',
    when: 'Botside is running as many scans as it can; Retry-After says how long to wait.',
  },
];

/** What each tool returns, in the words of the developers page. */
export const TOOL_RETURNS: Readonly<Record<ToolName, string>> = {
  list_checks:
    'The checks, the fixes and the platforms, as JSON. Nothing in it comes from a scanned site.',
  get_fix_snippet:
    "The fix's title, effort and role, the checks that offer it, and its snippet for the platform: code or numbered steps, a file name where there is one, and caveats. The snippet is null when the fix has no version for the platform, and availablePlatforms names those that have one.",
  audit_site:
    'The status of every check with its evidence and fix ids, the score, the product facts, the fixes the report offers and the address of the report page. Text from the site sits under untrusted. A refusal is an error result with a code, a sentence and, where it helps, the seconds to wait.',
};
