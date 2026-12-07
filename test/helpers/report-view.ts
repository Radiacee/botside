import { AUTHOR } from '@/lib/config';
import { SOURCES } from '@/lib/data/sources';
import {
  PLATFORMS,
  type CatalogGapId,
  type CheckId,
  type Group,
  type Platform,
  type SourceId,
} from '@/lib/ids';
import { catalogCsvPath, checkPath, exportPath, reportPath } from '@/lib/pages';
import {
  CATALOG_NOTICES,
  CONFIDENCE_LABELS,
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  FACT_STATE_LABELS,
  FETCH_LABELS,
  GAP_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  anchorFor,
  propertyLabel,
  weightNote,
} from '@/lib/report/labels';
import type {
  CatalogRowView,
  CatalogSortKey,
  CatalogView,
  CheckView,
  FetchRowView,
  FixView,
  HighlightedCode,
  Inline,
  PlatformTab,
  ReportView,
  SnippetLang,
  SnippetView,
  SourceView,
} from '@/lib/report/view-types';
import type { EvidenceLevel, Status, Weight } from '@/lib/types';
import { HOSTILE } from './fix-context';
import type { DeepPartial } from './snapshot';

/*
 * View models for component tests: a full live report, the same report with a hostile string
 * in every field a scanned site can reach, and one catalog view of each kind. Every builder
 * returns a fresh object.
 */

const URL_LIVE = 'https://lumen-candle.example/';
const PRODUCT_URL = 'https://lumen-candle.example/products/amber-glow-candle';
const PLATFORM_NAMES: Record<Platform, string> = {
  shopify: 'Shopify',
  wordpress: 'WordPress',
  webflow: 'Webflow',
  nextjs: 'Next.js',
  html: 'HTML',
};
const CATALOG_SORT_KEYS: readonly CatalogSortKey[] = [
  'gaps',
  'title',
  'words',
  'images',
];

/** Code as lib/highlight.ts gives it when Shiki fails: escaped text in a plain pre. */
function highlighted(code: string, lang: SnippetLang): HighlightedCode {
  const escaped = code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
  return {
    lang,
    code,
    html: `<pre class="shiki botside" tabindex="0"><code>${escaped}</code></pre>`,
  };
}

function source(id: SourceId): SourceView {
  const { title, publisher, url, confidence } = SOURCES[id];
  return { id, title, publisher, url, searchLevel: confidence === 'search' };
}

function tabs(url: string, anchor?: string): PlatformTab[] {
  return PLATFORMS.map((platform) => ({
    platform,
    label: PLATFORM_NAMES[platform],
    href: reportPath(url, {
      platform: platform === 'shopify' ? null : platform,
      hash: anchor,
    }),
    current: platform === 'shopify',
    detected: platform === 'shopify',
  }));
}

/** A fix view: the Liquid robots.txt fix for Shopify, with its file name, two caveats and five tabs. */
export function makeFixView(overrides: Partial<FixView> = {}): FixView {
  return { ...robotsFix(), ...overrides };
}

function robotsFix(): FixView {
  const anchor = anchorFor('fix', 'robots-ai-rules');
  const code = [
    '{% for group in robots.default_groups %}',
    '  {{- group.user_agent }}',
    '  {%- for rule in group.rules -%}',
    '    {{ rule }}',
    '  {%- endfor -%}',
    '{% endfor %}',
    '',
  ].join('\n');
  const snippet: SnippetView = {
    kind: 'code',
    platform: 'shopify',
    filename: 'templates/robots.txt.liquid',
    code: highlighted(code, 'liquid'),
    caveats: [
      'Shopify says a custom template does not always match the file it generates itself.',
      'Check https://your-site.example/robots.txt after publishing.',
    ],
  };
  return {
    id: 'robots-ai-rules',
    anchor,
    title: 'Let AI search crawlers through robots.txt',
    effort: EFFORT_LABELS.minutes,
    role: ROLE_LABELS.owner,
    why: 'robots.txt blocks crawlers that AI search uses to read pages.',
    platformName: 'Shopify',
    snippet,
    tabs: tabs(URL_LIVE, anchor),
  };
}

function reviewsFix(): FixView {
  const anchor = anchorFor('fix', 'reviews-server-rendered');
  const steps: Inline[][] = [
    [
      { kind: 'text', text: 'Open the review app settings and turn on ' },
      { kind: 'code', text: 'server-side rendering' },
      { kind: 'text', text: '.' },
    ],
    [
      {
        kind: 'text',
        text: 'Add the rating block below to the product template.',
      },
    ],
    [
      {
        kind: 'text',
        text: 'Publish the theme, then scan the product page again.',
      },
    ],
  ];
  return {
    id: 'reviews-server-rendered',
    anchor,
    title: 'Put the rating in the HTML',
    effort: EFFORT_LABELS.hour,
    role: ROLE_LABELS.developer,
    why: 'The rating is drawn by JavaScript, so a crawler that runs none does not see it.',
    platformName: 'Shopify',
    snippet: {
      kind: 'instructions',
      platform: 'shopify',
      steps,
      blocks: [
        highlighted(
          '{{ product.metafields.reviews.rating.value }}\n',
          'liquid',
        ),
      ],
      caveats: [],
    },
    tabs: tabs(URL_LIVE, anchor),
  };
}

interface CheckSpec {
  id: CheckId;
  group: Group;
  title: string;
  status: Status;
  level: EvidenceLevel;
  weight: Weight;
  summary: string;
  sources?: SourceId[];
}

function check(spec: CheckSpec, extra: Partial<CheckView> = {}): CheckView {
  return {
    id: spec.id,
    anchor: anchorFor('check', spec.id),
    title: spec.title,
    status: spec.status,
    statusLabel: STATUS_LABELS[spec.status],
    evidence: {
      level: spec.level,
      label: EVIDENCE_LABELS[spec.level],
      scope: 'Measured on the HTML a crawler receives.',
    },
    weightNote: weightNote(spec.group, spec.weight),
    summary: spec.summary,
    details: [],
    appliesTo: null,
    sources: (spec.sources ?? []).map(source),
    docsHref: checkPath(spec.id),
    managedNote: null,
    fixes: [],
    fixRefs: [],
    ...extra,
  };
}

/** A check view: a failed Reach check with one detail and one source, no fixes. */
export function makeCheckView(overrides: Partial<CheckView> = {}): CheckView {
  return check(
    {
      id: 'reach.robots-ai',
      group: 'reach',
      title: 'AI crawlers allowed by robots.txt',
      status: 'fail',
      level: 'strong',
      weight: 'critical',
      summary: 'robots.txt blocks 3 of the AI search crawlers Botside checks.',
      sources: ['rfc9309'],
    },
    {
      details: [
        {
          label: 'Blocked',
          value: 'GPTBot, ClaudeBot, PerplexityBot',
          status: 'fail',
        },
      ],
      ...overrides,
    },
  );
}

function baseReportView(): ReportView {
  const robots = robotsFix();
  const reviews = reviewsFix();
  const fetchRow = (
    id: FetchRowView['id'],
    state: FetchRowView['state'],
    url: string | null,
    outcome: string,
    time: string | null,
    size: string | null,
  ): FetchRowView => ({
    id,
    label: FETCH_LABELS[id],
    state,
    url,
    outcome,
    time,
    size,
  });
  return {
    mode: 'live',
    url: URL_LIVE,
    href: URL_LIVE,
    host: 'lumen-candle.example',
    scannedAt: '2026-12-06 10:00 UTC',
    region: 'fra1',
    platform: {
      detected: 'shopify',
      detectedName: 'Shopify',
      confidence: CONFIDENCE_LABELS.high,
      signals: ['Shopify.theme object', 'cdn.shopify.com assets'],
      shown: 'shopify',
      shownName: 'Shopify',
      overridden: false,
      undetected: false,
    },
    tabs: tabs(URL_LIVE),
    samplePage: { url: PRODUCT_URL, href: PRODUCT_URL },
    score: {
      assessable: true,
      score: 49,
      reach: 40,
      read: 66,
      capNote: 'The score is capped at 49 because a critical check failed.',
      assessed: 13,
      total: 18,
    },
    botView: {
      excerpt:
        'Amber Glow Candle\nA slow-burning soy candle with notes of amber and cedar.',
      truncated: false,
      wordCount: 182,
      size: '61.2 KB',
      facts: [
        {
          label: 'Product name',
          state: 'found',
          stateLabel: FACT_STATE_LABELS.found,
        },
        {
          label: 'Price',
          state: 'jsonld-only',
          stateLabel: FACT_STATE_LABELS['jsonld-only'],
        },
        {
          label: 'Rating',
          state: 'missing',
          stateLabel: FACT_STATE_LABELS.missing,
        },
        {
          label: 'Availability',
          state: 'unknown',
          stateLabel: FACT_STATE_LABELS.unknown,
        },
      ],
    },
    fixList: [
      makeCheckView({ fixes: [robots] }),
      check(
        {
          id: 'read.reviews-visible',
          group: 'read',
          title: 'Reviews visible without JavaScript',
          status: 'warn',
          level: 'strong',
          weight: 'medium',
          summary:
            'The rating is loaded by a review widget after the page loads.',
        },
        {
          details: [{ label: 'Review widget', value: 'loaded by JavaScript' }],
          appliesTo: 'Checked on the sampled product page.',
          fixes: [reviews],
          fixRefs: [{ title: robots.title, anchor: robots.anchor }],
        },
      ),
    ],
    google: [
      check({
        id: 'google.jsonld-valid',
        group: 'google',
        title: 'Structured data parses',
        status: 'pass',
        level: 'required',
        weight: 'high',
        summary: 'Every JSON-LD block parses.',
        sources: ['google-merchant-listing'],
      }),
      check(
        {
          id: 'google.product-listing',
          group: 'google',
          title: 'Merchant listing: required properties',
          status: 'fail',
          level: 'required',
          weight: 'critical',
          summary: 'The Product structured data lacks 2 required properties.',
          sources: ['google-merchant-listing'],
        },
        {
          details: [
            {
              label: 'Missing',
              value: 'Price above zero, Currency',
              status: 'fail',
            },
          ],
        },
      ),
      check({
        id: 'google.product-recommended',
        group: 'google',
        title: 'Merchant listing: recommended properties',
        status: 'warn',
        level: 'required',
        weight: 'medium',
        summary: 'The Product structured data lacks 2 recommended properties.',
      }),
      check({
        id: 'google.organization',
        group: 'google',
        title: 'Organization structured data',
        status: 'info',
        level: 'emerging',
        weight: 'none',
        summary: 'No Organization structured data was found.',
      }),
    ],
    handled: [
      check(
        {
          id: 'reach.sitemap',
          group: 'reach',
          title: 'Sitemap',
          status: 'pass',
          level: 'strong',
          weight: 'low',
          summary: 'robots.txt lists a sitemap that lists 24 URLs.',
          sources: ['sitemaps-protocol'],
        },
        { managedNote: 'Shopify generates the store sitemap.' },
      ),
    ],
    optional: [
      check({
        id: 'agents.ucp-profile',
        group: 'agents',
        title: 'UCP profile',
        status: 'info',
        level: 'emerging',
        weight: 'none',
        summary: 'The store serves a UCP profile.',
        sources: ['shopify-ucp-profiles'],
      }),
    ],
    passed: [
      check({
        id: 'reach.fetch',
        group: 'reach',
        title: 'The page answers',
        status: 'pass',
        level: 'strong',
        weight: 'critical',
        summary: 'The page answered with HTTP 200.',
      }),
      check({
        id: 'reach.indexability',
        group: 'reach',
        title: 'Indexable',
        status: 'pass',
        level: 'required',
        weight: 'high',
        summary: 'No noindex rule was found.',
      }),
      check({
        id: 'read.raw-text',
        group: 'read',
        title: 'Text in the HTML',
        status: 'pass',
        level: 'strong',
        weight: 'high',
        summary: 'The HTML holds 182 words of text.',
      }),
    ],
    notAssessed: [
      check({
        id: 'agents.markdown-negotiation',
        group: 'agents',
        title: 'Markdown version',
        status: 'unknown',
        level: 'emerging',
        weight: 'none',
        summary: 'The Markdown request got no usable answer.',
      }),
    ],
    notApplicable: [
      check({
        id: 'reach.redirects-canonical',
        group: 'reach',
        title: 'Redirects and canonical',
        status: 'na',
        level: 'strong',
        weight: 'low',
        summary: 'Not applicable to this page.',
      }),
    ],
    googleVerdict: {
      state: 'not-eligible',
      label: 'Not eligible for merchant listings',
      missingRequired: [
        propertyLabel('offers.price'),
        propertyLabel('offers.priceCurrency'),
      ],
      missingRecommended: [propertyLabel('brand'), propertyLabel('identifier')],
    },
    fetches: [
      fetchRow(
        'robots',
        'done',
        'https://lumen-candle.example/robots.txt',
        'HTTP 200',
        '12 ms',
        '1.2 KB',
      ),
      fetchRow('page', 'done', URL_LIVE, 'HTTP 200', '84 ms', '61.2 KB'),
      fetchRow(
        'sitemap',
        'done',
        'https://lumen-candle.example/sitemap.xml',
        'HTTP 200',
        '20 ms',
        '3.4 KB',
      ),
      fetchRow(
        'llms',
        'failed',
        'https://lumen-candle.example/llms.txt',
        'timed out',
        '8.0 s',
        null,
      ),
      fetchRow(
        'agentsMd',
        'done',
        'https://lumen-candle.example/agents.md',
        'HTTP 404',
        '9 ms',
        '512 B',
      ),
      fetchRow(
        'ucp',
        'skipped',
        'https://lumen-candle.example/.well-known/ucp',
        'skipped: the scan ran out of budget',
        null,
        null,
      ),
      fetchRow(
        'productPage',
        'done',
        PRODUCT_URL,
        'HTTP 200',
        '91 ms',
        '64.0 KB',
      ),
    ],
    actions: {
      rescan: { url: URL_LIVE, platform: null },
      rescanWait: 'You can re-scan in 30 seconds.',
      markdownHref: exportPath(URL_LIVE),
      email: {
        subject: 'AI-readiness report for lumen-candle.example',
        body: 'Botside checked lumen-candle.example and found 2 things to fix.',
      },
    },
    hire: { url: AUTHOR.hireUrl, name: AUTHOR.name },
  };
}

/**
 * A live report of a Shopify store: two fix-list checks (a failed one with a Liquid code fix,
 * a warned one with an instructions fix that refers to the first), four Google checks with a
 * not-eligible verdict, one check in each of the other sections but three passed, four fact
 * chips (one per state), seven fetch rows and every action. Overrides merge key by key;
 * arrays and null replace, and so does an object whose `assessable` or `kind` differs.
 */
export function makeReportView(
  overrides: DeepPartial<ReportView> = {},
): ReportView {
  return merge(baseReportView(), overrides) as ReportView;
}

/**
 * {@link makeReportView} with HOSTILE in every field a scanned site can reach, and (to test
 * the components rather than the generators) in every fix title, why, caveat, step and code.
 * Links to scanned addresses are null.
 */
export function hostileReportView(): ReportView {
  const view = baseReportView();
  const hostileFix = (fix: FixView): FixView => {
    const snippet = fix.snippet;
    return {
      ...fix,
      title: HOSTILE,
      why: HOSTILE,
      snippet:
        snippet === null
          ? null
          : snippet.kind === 'code'
            ? {
                ...snippet,
                code: highlighted(HOSTILE, snippet.code.lang),
                caveats: [HOSTILE],
              }
            : {
                ...snippet,
                steps: snippet.steps.map(() => [
                  { kind: 'text', text: HOSTILE },
                ]),
                blocks: snippet.blocks.map((block) =>
                  highlighted(HOSTILE, block.lang),
                ),
                caveats: [HOSTILE],
              },
    };
  };
  const hostileCheck = (item: CheckView): CheckView => ({
    ...item,
    summary: HOSTILE,
    evidence: { ...item.evidence, scope: HOSTILE },
    details: [
      { label: HOSTILE, value: HOSTILE },
      ...item.details.map(() => ({ label: HOSTILE, value: HOSTILE })),
    ],
    fixes: item.fixes.map(hostileFix),
  });
  const sections = [
    'fixList',
    'google',
    'handled',
    'optional',
    'passed',
    'notAssessed',
    'notApplicable',
  ] as const;
  for (const section of sections)
    view[section] = view[section].map(hostileCheck);
  return {
    ...view,
    url: HOSTILE,
    href: null,
    host: HOSTILE,
    platform: {
      ...view.platform,
      signals: [HOSTILE, ...view.platform.signals],
    },
    samplePage: { url: HOSTILE, href: null },
    botView: { ...view.botView, excerpt: `${HOSTILE}\n${HOSTILE}` },
    googleVerdict: {
      ...view.googleVerdict,
      missingRequired: [HOSTILE],
      missingRecommended: [HOSTILE],
    },
    fetches: view.fetches.map((row) => ({ ...row, url: HOSTILE })),
  };
}

function catalogRow(
  handle: string,
  title: string,
  fields: Pick<
    CatalogRowView,
    | 'words'
    | 'images'
    | 'variants'
    | 'sku'
    | 'vendor'
    | 'productType'
    | 'barcode'
  >,
  gaps: CatalogGapId[],
  unknown: CatalogGapId[],
): CatalogRowView {
  const label = (id: CatalogGapId) => ({ id, label: GAP_LABELS[id] });
  return {
    handle,
    title,
    href: `https://lumen-candle.example/products/${handle}`,
    ...fields,
    gaps: gaps.map(label),
    unknown: unknown.map(label),
  };
}

/** A catalog view of each kind, for the lumen store. */
export function makeCatalogView(kind: CatalogView['kind']): CatalogView {
  switch (kind) {
    case 'none':
      return { kind: 'none' };
    case 'offer':
      return { kind: 'offer', url: URL_LIVE, platform: null };
    case 'sample':
      return {
        kind: 'sample',
        summary:
          "Botside read 3 products from this store's public product data. 1 has a thin description.",
        sampledAt: '2026-12-06 10:00 UTC',
        rows: [
          catalogRow(
            'amber-glow-candle',
            'Amber Glow Candle',
            {
              words: '64',
              images: '3',
              variants: '2',
              sku: 'present',
              vendor: 'present',
              productType: 'present',
              barcode: 'present',
            },
            [],
            [],
          ),
          catalogRow(
            'wick-trimmer',
            'Wick Trimmer',
            {
              words: '12',
              images: '1',
              variants: '1',
              sku: 'present',
              vendor: 'present',
              productType: 'present',
              barcode: 'missing',
            },
            ['thin-description', 'single-image', 'missing-barcode'],
            [],
          ),
          catalogRow(
            'gift-set-trio',
            'Gift Set Trio',
            {
              words: '41',
              images: '3',
              variants: 'not read',
              sku: 'unknown',
              vendor: 'present',
              productType: 'present',
              barcode: 'unknown',
            },
            [],
            ['missing-sku', 'missing-barcode'],
          ),
        ],
        atLimit: false,
        csvHref: catalogCsvPath(URL_LIVE),
        sort: {
          key: 'gaps',
          hrefs: Object.fromEntries(
            CATALOG_SORT_KEYS.map((key) => [
              key,
              reportPath(URL_LIVE, { sort: key, hash: 'product-data' }),
            ]),
          ) as Record<CatalogSortKey, string>,
        },
      };
    case 'unavailable':
      return {
        kind: 'unavailable',
        summary: "Botside could not read this store's public product data.",
      };
    case 'refused':
      return {
        kind: 'refused',
        message: CATALOG_NOTICES['rate-limited'],
        url: URL_LIVE,
        platform: null,
      };
  }
}

// Objects merge key by key; arrays, null and primitives replace; an object whose
// discriminant (`assessable` or `kind`) differs from the base's replaces it whole.
function merge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (!isPlainObject(patch) || !isPlainObject(base))
    return structuredClone(patch);
  for (const key of ['assessable', 'kind']) {
    if (key in patch && patch[key] !== base[key]) {
      return structuredClone(patch);
    }
  }
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    result[key] = merge(base[key], value);
  }
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
