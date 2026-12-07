import { listText } from '../audit/facts';
import { getCheck } from '../audit/registry';
import { STATUS_LABELS } from '../report/labels';
import type { ExplainFacts } from './facts';
import { capSentence, NOT_ASSESSABLE_REASONS } from './prompt';

// The most checks of the fix list the summary names.
const MAX_NAMED = 3;

/**
 * The summary Botside writes without a model, from the facts alone: the score, the fix list
 * and, when the merchant-listing check passed or failed, Google's rule. It claims nothing
 * beyond the checks and names no text of the page.
 */
export function fallbackSummary(facts: ExplainFacts): string {
  return [scoreSentences(facts), fixSentences(facts), googleSentence(facts)]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

function scoreSentences({ score, assessed, total }: ExplainFacts): string {
  if (!score.assessable) {
    return `Botside could not score this page, because ${NOT_ASSESSABLE_REASONS[score.reason]}.`;
  }
  const scored = `Botside scored this page ${score.score} out of 100 for Reach and Read, from ${assessed} of ${total} checks.`;
  return score.capped ? `${scored} ${capSentence()}` : scored;
}

function fixSentences({ sections, score }: ExplainFacts): string {
  const named = sections.fixList.map(
    ({ id, status }) =>
      `"${getCheck(id).title}" (${STATUS_LABELS[status].toLowerCase()})`,
  );
  if (named.length === 0) {
    // Beside "could not score", "nothing needs fixing" would read as a clean result.
    if (score.assessable) return 'Nothing in the scored checks needs fixing.';
    const covered =
      'With no score, the fix list covers only the scored checks Botside could complete, and none of them needs fixing.';
    return sections.notAssessed.length > 0
      ? `${covered} The report lists the checks that could not be assessed.`
      : covered;
  }
  const first =
    named.length === 1
      ? `1 scored check needs fixing: ${named[0]}.`
      : `${named.length} scored checks need fixing, the most important first: ${listText(named, MAX_NAMED)}.`;
  return `${first} The report shows what to change.`;
}

function googleSentence({ sections }: ExplainFacts): string {
  const listing = sections.google.find(
    (check) => check.id === 'google.product-listing',
  );
  switch (listing?.status) {
    case 'pass':
      return 'The product data has what Google requires for merchant listings, which Botside reports outside the score.';
    case 'fail':
      return 'The product data lacks something Google requires for merchant listings, which Botside reports outside the score.';
    default:
      return '';
  }
}
