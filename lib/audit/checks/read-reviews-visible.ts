import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'read.reviews-visible',
  group: 'read',
  title: 'Reviews are in the HTML',
  evidence: {
    level: 'strong',
    scope:
      'Browser-rendered widgets are invisible to crawlers that do not run JavaScript',
    sourceIds: ['vercel-ai-crawler', 'shopify-metafields'],
  },
  weight: 'medium',
  fixIds: ['reviews-server-rendered'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
