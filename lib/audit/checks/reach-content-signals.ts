import { contentSignalsFor } from '../../parse/robots';
import type { CheckDefinition } from '../../types';
import { robotsProblem, unreachableSite } from '../facts';

// What each Content Signal governs, in plain words.
const SIGNAL_NAMES = new Map([
  ['search', 'search results'],
  ['ai-input', 'AI answers'],
  ['ai-train', 'AI training'],
]);

const WHAT_SIGNALS_DO =
  'the optional way to say whether its content may be used for search results, AI answers or AI training';

export const check: CheckDefinition = {
  id: 'reach.content-signals',
  group: 'reach',
  title: 'Content-Signal preferences',
  evidence: {
    level: 'emerging',
    scope: "Cloudflare's Content Signals policy; early adoption",
    sourceIds: ['cloudflare-content-signals'],
  },
  weight: 'none',
  fixIds: ['content-signals'],
  run: (s) => {
    // A site that cannot be reached at all says nothing about its robots.txt.
    const site = unreachableSite(s);
    if (site !== null) {
      return {
        status: 'unknown',
        summary: `The site could not be reached (${site.reason}), so Botside cannot tell whether its robots.txt declares Content Signals.`,
      };
    }
    if (s.robots.state === 'unreachable') {
      return {
        status: 'unknown',
        summary: `This site's robots.txt ${robotsProblem(s)}, so Botside cannot tell whether it declares Content Signals.`,
      };
    }
    // Only signals in the groups every crawler obeys speak for the whole site.
    const signals = Object.entries(contentSignalsFor(s.robots.file, '*'));
    if (signals.length === 0) {
      return {
        status: 'info',
        summary:
          s.robots.state === 'absent'
            ? `This site has no robots.txt, so it declares no Content Signals, ${WHAT_SIGNALS_DO}.`
            : `This site's robots.txt declares no Content Signals, ${WHAT_SIGNALS_DO}.`,
        fixIds: ['content-signals'],
      };
    }
    const named = signals.map(([key, value]) => ({
      key,
      name: SIGNAL_NAMES.get(key),
      value,
    }));
    return {
      status: 'info',
      summary: `This site's robots.txt tells every crawler how its content may be used (${named
        .map(({ key, name, value }) => `${name ?? key}: ${value}`)
        .join(', ')}).`,
      details: named.map(({ key, name, value }) => ({
        label:
          name === undefined
            ? key
            : `${name.charAt(0).toUpperCase()}${name.slice(1)} (${key})`,
        value,
      })),
    };
  },
};
