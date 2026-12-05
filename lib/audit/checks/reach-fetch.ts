import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.fetch',
  group: 'reach',
  title: 'Bots can load the page',
  evidence: {
    level: 'strong',
    scope: 'What an unverified cloud client receives',
    sourceIds: ['vercel-ai-crawler'],
  },
  weight: 'critical',
  fixIds: ['bot-challenge'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
