import { THRESHOLDS } from '../../config';
import type { CheckDefinition, CheckOutcome } from '../../types';
import { pageReadable } from '../context';
import { HTML_LIMIT, countText, unreadablePage } from '../facts';

// The most of a <noscript> message a detail repeats: the report stays small even when a
// page puts its whole content there.
const MAX_MESSAGE_CHARS = 300;

export const check: CheckDefinition = {
  id: 'read.raw-text',
  group: 'read',
  title: 'Content is in the raw HTML',
  evidence: {
    level: 'strong',
    scope: 'AI crawlers fetch HTML and do not run JavaScript',
    sourceIds: ['vercel-ai-crawler'],
  },
  weight: 'critical',
  fixIds: ['app-shell-ssr'],
  run: (s) => {
    const { page } = s;
    if (!pageReadable(page)) {
      return unreadablePage(s, 'how much of its text is in the HTML');
    }
    const { appShell, wordCount, noscriptText } = page.facts;
    const words = countText(wordCount, 'word');
    // Past the size limit the page may hold all the text the part read lacks, so thin text
    // there, an app shell included, is not known to be missing.
    if (page.result.truncated && wordCount < THRESHOLDS.thinTextWords) {
      return {
        status: 'unknown',
        summary: `This page is larger than the ${HTML_LIMIT} of HTML Botside reads, and the part it read holds only ${words} of text, so we could not check how much of its text is in the HTML.`,
      };
    }
    if (appShell.detected) {
      const outcome: CheckOutcome = {
        status: 'fail',
        summary: `This page's HTML is an empty app shell${appShell.root === null ? '' : ` (${appShell.root})`} with ${words} of text, so crawlers that do not run JavaScript see almost nothing.`,
        fixIds: ['app-shell-ssr'],
      };
      if (noscriptText !== '') {
        outcome.details = [
          {
            label: 'Message for browsers without JavaScript',
            value: shortened(noscriptText),
          },
        ];
      }
      return outcome;
    }
    if (wordCount < THRESHOLDS.thinTextWords) {
      return {
        status: 'warn',
        summary: `This page has only ${words} of text in its HTML, so crawlers that do not run JavaScript have little to read.`,
      };
    }
    return {
      status: 'pass',
      summary: `This page has ${words} of text in its HTML, which crawlers can read without running JavaScript.`,
    };
  },
};

function shortened(text: string): string {
  return text.length > MAX_MESSAGE_CHARS
    ? `${text.slice(0, MAX_MESSAGE_CHARS).trimEnd()}…`
    : text;
}
