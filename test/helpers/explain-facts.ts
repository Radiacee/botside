import { POLICY } from '@/lib/data/policy-facts';
import type { ExplainCheck, ExplainFacts } from '@/lib/explain/facts';
import type { CheckId } from '@/lib/ids';
import type { Status } from '@/lib/types';

/** A check of a section: on the input page unless `sampled`. */
export function check(
  id: CheckId,
  status: Status,
  sampled = false,
): ExplainCheck {
  return { id, status, onSampledProductPage: sampled };
}

/**
 * The hand-built facts of "Fixture facts for Milestone 4": Shopify, detected, a store's home
 * page, scored 62 (Reach 75, Read 50) from 15 of 16 checks.
 */
export const FACTS: ExplainFacts = {
  platform: 'shopify',
  platformDetected: true,
  siteType: 'store',
  pageType: 'home',
  score: { assessable: true, score: 62, reach: 75, read: 50, capped: false },
  assessed: 15,
  total: 16,
  sections: {
    fixList: [
      check('read.raw-text', 'fail'),
      check('read.key-facts', 'warn', true),
    ],
    google: [check('google.product-listing', 'fail', true)],
    handled: [check('agents.discovery-files', 'info')],
    optional: [check('reach.content-signals', 'info')],
    passed: [check('reach.fetch', 'pass')],
    notAssessed: [check('reach.sitemap', 'unknown')],
    notApplicable: [check('read.reviews-visible', 'na')],
  },
  productFacts: [
    { fact: 'name', state: 'found' },
    { fact: 'price', state: 'jsonld-only' },
  ],
  fixes: ['app-shell-ssr', 'product-jsonld'],
  missingRequired: ['offers.price'],
  missingRecommended: ['brand'],
};

/** `explainPrompt(FACTS)`, as measured with a prototype of the grammar. */
export const FACTS_PROMPT = [
  'Platform: Shopify',
  'Site: a store',
  'Page: a home page',
  'Score: 62 out of 100 for Reach and Read (Reach 75, Read 50)',
  'Checks assessed: 15 of 16',
  '',
  'Fix list, most important first:',
  '- Content is in the raw HTML: Fail (critical weight, STRONG evidence)',
  '- Product facts are readable: Warning (high weight, STRONG evidence), checked on a sampled product page',
  '',
  'Google merchant-listing eligibility (a rule of Google, reported outside the score):',
  '- Eligible for Google merchant listings: Fail',
  'Required and missing: Price above zero',
  'Recommended and absent: Brand',
  '',
  'Handled by the platform: llms.txt and agents.md',
  'Optional or unproven, never scored: Content-Signal preferences',
  'Passed: Bots can load the page',
  'Could not be assessed: Sitemap is discoverable',
  'Not applicable: Reviews are in the HTML',
  'Product facts a crawler finds: Product name found; Price only in structured data',
  'Fixes the report offers: Render the content on the server; Complete the product structured data',
].join('\n');

/** `fallbackSummary(FACTS)`. */
export const FACTS_FALLBACK =
  'Botside scored this page 62 out of 100 for Reach and Read, from 15 of 16 checks. 2 scored checks need fixing, the most important first: "Content is in the raw HTML" (fail) and "Product facts are readable" (warning). The report shows what to change. The product data lacks something Google requires for merchant listings, which Botside reports outside the score.';

/** FACTS with a score capped by a failed critical check, and no Read score. */
export const CAPPED_FACTS: ExplainFacts = {
  ...FACTS,
  score: {
    assessable: true,
    score: POLICY.criticalCap,
    reach: 40,
    read: null,
    capped: true,
  },
};

/** Nothing detected, nothing to fix, nothing of a store, and no score. */
export const EMPTY_FACTS: ExplainFacts = {
  platform: 'html',
  platformDetected: false,
  siteType: 'site',
  pageType: 'other',
  score: { assessable: false, reason: 'too-few-checks' },
  assessed: 3,
  total: 16,
  sections: {
    fixList: [],
    google: [],
    handled: [],
    optional: [],
    passed: [check('reach.fetch', 'pass')],
    notAssessed: [],
    notApplicable: [],
  },
  productFacts: [],
  fixes: [],
  missingRequired: [],
  missingRecommended: [],
};

/** FACTS with one check to fix and a merchant listing that passed. */
export const ONE_FIX_FACTS: ExplainFacts = {
  ...FACTS,
  sections: {
    ...FACTS.sections,
    fixList: [check('read.key-facts', 'warn', true)],
    google: [check('google.product-listing', 'pass', true)],
  },
  missingRequired: [],
};

/** FACTS with five failed checks on its fix list. */
export const FIVE_FIXES_FACTS: ExplainFacts = {
  ...FACTS,
  sections: {
    ...FACTS.sections,
    fixList: [
      check('reach.fetch', 'fail'),
      check('reach.robots-ai', 'fail'),
      check('reach.indexability', 'fail'),
      check('read.raw-text', 'fail'),
      check('read.key-facts', 'fail'),
    ],
    passed: [],
  },
};
