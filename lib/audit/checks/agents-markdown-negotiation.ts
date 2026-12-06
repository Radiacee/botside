import type { CheckDefinition, CheckOutcome } from '../../types';
import { clip } from '../wording';

export const check: CheckDefinition = {
  id: 'agents.markdown-negotiation',
  group: 'agents',
  title: 'Markdown for agents',
  evidence: {
    level: 'emerging',
    scope: "Cloudflare's Markdown for Agents; used by some coding agents",
    sourceIds: ['cloudflare-markdown-agents'],
  },
  weight: 'none',
  fixIds: [],
  run: (s) => {
    const { state, contentType } = s.markdown;
    if (state === 'unknown') {
      return {
        status: 'unknown',
        // Collection asks only when robots.txt can judge the origin the page ended on.
        summary:
          s.records.markdown === undefined
            ? 'Botside did not ask for a Markdown version of this page, so it could not tell whether there is one.'
            : 'Botside could not tell whether this page has a Markdown version, because the request for one did not get a usable answer.',
      };
    }
    const outcome: CheckOutcome = {
      status: 'info',
      summary:
        state === 'supported'
          ? 'This page returns a Markdown version to AI agents that ask for one.'
          : 'This page does not return a Markdown version when an AI agent asks for one, which is normal: a Markdown version is an optional extra.',
    };
    if (contentType !== null) {
      outcome.details = [
        { label: 'Content type returned', value: clip(contentType) },
      ];
    }
    return outcome;
  },
};
