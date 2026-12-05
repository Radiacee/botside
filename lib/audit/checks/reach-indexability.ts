import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.indexability',
  group: 'reach',
  title: 'The page can be indexed and quoted',
  evidence: {
    level: 'required',
    scope: 'Google: AI features need an indexed, snippet-eligible page',
    sourceIds: ['google-ai-features'],
  },
  weight: 'critical',
  fixIds: ['noindex-removal'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
