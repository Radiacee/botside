import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'read.key-facts',
  group: 'read',
  title: 'Product facts are readable',
  evidence: {
    level: 'strong',
    scope:
      'Facts must be in the HTML a crawler receives; visible text beats markup-only',
    sourceIds: ['vercel-ai-crawler', 'searchviu-jsonld-test', 'shopify-robots'],
  },
  weight: 'high',
  fixIds: ['robots-unblock-policies'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
