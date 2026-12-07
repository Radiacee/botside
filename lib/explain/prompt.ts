import { PRODUCT_FACT_LABELS } from '../audit/facts';
import { getCheck } from '../audit/registry';
import type { NotAssessableCode } from '../audit/score';
import { POLICY } from '../data/policy-facts';
import { FIX_META } from '../fixes/meta';
import { platformName } from '../fixes/vocabulary';
import {
  EVIDENCE_LABELS,
  FACT_STATE_LABELS,
  PRODUCT_PROPERTY_LABELS,
  STATUS_LABELS,
} from '../report/labels';
import type { PageType } from '../types';
import type { ExplainCheck, ExplainFacts } from './facts';

/** What the model is told, the same for every report. */
export const EXPLAIN_INSTRUCTIONS = [
  'You write a short summary of a website audit for the owner of the site.',
  'Botside made the audit: it fetched one page the way an AI crawler that runs no JavaScript does, and ran its checks.',
  'The message holds every result. Use only what it says: add no fact, number, cause or advice of your own.',
  'Write 3 to 5 sentences of plain text, at most 110 words. No headings, lists, links, Markdown or emoji.',
  'Say what works, then what to fix first, in the order of the fix list.',
  'Call the page "this page" and the tool "Botside". Write in the third person, never in the first.',
  'Google merchant-listing results are a rule of Google, reported outside the score. Say so if you mention them.',
  'Items listed as optional or unproven are optional. Never present them as problems.',
  'Promise nothing. Do not mention rankings, traffic, sales, citations or what AI assistants will recommend.',
].join('\n');

/** Why a score is not assessable, as the prompt and the fallback summary word it. */
export const NOT_ASSESSABLE_REASONS: Readonly<
  Record<NotAssessableCode, string>
> = {
  'content-not-read': "too little of the page's content could be read",
  'too-few-checks': 'too few of the checks could be completed',
  other: 'the score could not be calculated',
};

const PAGE_TEXT: Readonly<Record<PageType, string>> = {
  product: 'a product page',
  home: 'a home page',
  other: 'neither a home page nor a product page',
};

/**
 * The message the model is given: the facts as lines of text, in Botside's own titles and
 * labels, and nothing else (rule A4). A line whose list is empty is left out.
 */
export function explainPrompt(facts: ExplainFacts): string {
  const { sections } = facts;
  const lines = [
    `Platform: ${platformName(facts.platform)}${facts.platformDetected ? '' : ' (no platform detected; plain HTML assumed)'}`,
    facts.siteType === 'store'
      ? 'Site: a store'
      : 'Site: a site that does not appear to be a store',
    `Page: ${PAGE_TEXT[facts.pageType]}`,
    ...scoreLines(facts.score),
    `Checks assessed: ${facts.assessed} of ${facts.total}`,
    '',
    ...fixListLines(sections.fixList, facts.score.assessable),
    ...googleLines(facts),
  ];
  const rest = [
    listLine('Handled by the platform', titles(sections.handled)),
    listLine('Optional or unproven, never scored', titles(sections.optional)),
    listLine('Passed', titles(sections.passed)),
    listLine('Could not be assessed', titles(sections.notAssessed)),
    listLine('Not applicable', titles(sections.notApplicable)),
    listLine(
      'Product facts a crawler finds',
      facts.productFacts.map(
        ({ fact, state }) =>
          `${PRODUCT_FACT_LABELS[fact]} ${FACT_STATE_LABELS[state]}`,
      ),
    ),
    listLine(
      'Fixes the report offers',
      facts.fixes.map((id) => FIX_META[id].title),
    ),
  ].filter((line) => line !== null);
  if (rest.length > 0) lines.push('', ...rest);
  return lines.join('\n');
}

function scoreLines(score: ExplainFacts['score']): string[] {
  if (!score.assessable) {
    return [
      `Score: not assessable, because ${NOT_ASSESSABLE_REASONS[score.reason]}`,
    ];
  }
  const lines = [
    `Score: ${score.score} out of 100 for Reach and Read (Reach ${groupScore(score.reach)}, Read ${groupScore(score.read)})`,
  ];
  if (score.capped) lines.push(capSentence());
  return lines;
}

/** The sentence that says the score is capped. */
export function capSentence(): string {
  return `A failed critical check caps the score at ${POLICY.criticalCap}.`;
}

function groupScore(value: number | null): string {
  return value === null ? 'not assessed' : String(value);
}

function fixListLines(
  fixList: readonly ExplainCheck[],
  assessable: boolean,
): string[] {
  // With no score, an empty fix list is no clean result: it says so, rather than that
  // nothing needs fixing.
  if (fixList.length === 0) {
    return [
      assessable
        ? 'Fix list: nothing in the scored checks needs fixing.'
        : 'Fix list: with no score, it covers only the scored checks Botside could complete, and none of them needs fixing.',
    ];
  }
  return [
    'Fix list, most important first:',
    ...fixList.map(({ id, status, onSampledProductPage }) => {
      const { title, weight, evidence } = getCheck(id);
      const sampled = onSampledProductPage
        ? ', checked on a sampled product page'
        : '';
      return `- ${title}: ${STATUS_LABELS[status]} (${weight} weight, ${EVIDENCE_LABELS[evidence.level]} evidence)${sampled}`;
    }),
  ];
}

function googleLines(facts: ExplainFacts): string[] {
  const { google } = facts.sections;
  if (google.length === 0) return [];
  return [
    '',
    'Google merchant-listing eligibility (a rule of Google, reported outside the score):',
    ...google.map(
      ({ id, status }) => `- ${getCheck(id).title}: ${STATUS_LABELS[status]}`,
    ),
    ...[
      listLine(
        'Required and missing',
        propertyLabels(facts.missingRequired),
        ', ',
      ),
      listLine(
        'Recommended and absent',
        propertyLabels(facts.missingRecommended),
        ', ',
      ),
    ].filter((line) => line !== null),
  ];
}

/** The labels of the keys that PRODUCT_PROPERTY_LABELS knows. */
function propertyLabels(keys: readonly string[]): string[] {
  return keys
    .filter((key) => Object.hasOwn(PRODUCT_PROPERTY_LABELS, key))
    .map((key) => PRODUCT_PROPERTY_LABELS[key]);
}

function titles(checks: readonly ExplainCheck[]): string[] {
  return checks.map(({ id }) => getCheck(id).title);
}

function listLine(
  name: string,
  items: readonly string[],
  separator = '; ',
): string | null {
  return items.length === 0 ? null : `${name}: ${items.join(separator)}`;
}
