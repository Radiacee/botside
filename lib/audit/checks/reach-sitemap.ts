import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.sitemap',
  group: 'reach',
  title: 'Sitemap is discoverable',
  evidence: {
    level: 'strong',
    scope: 'Helps crawlers find and refresh pages',
    sourceIds: ['sitemaps-protocol'],
  },
  weight: 'medium',
  fixIds: ['sitemap'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
