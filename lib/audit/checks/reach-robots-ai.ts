import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.robots-ai',
  group: 'reach',
  title: 'robots.txt lets AI search bots in',
  evidence: {
    level: 'required',
    scope: 'Robots Exclusion Protocol (RFC 9309), for crawlers that honour it',
    sourceIds: [
      'rfc9309',
      'openai-bots',
      'anthropic-bots',
      'perplexity-bots',
      'google-crawlers',
      'bing-ai-controls',
    ],
  },
  weight: 'critical',
  fixIds: ['robots-ai-rules'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
