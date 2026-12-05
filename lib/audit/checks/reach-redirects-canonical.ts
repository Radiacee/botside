import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.redirects-canonical',
  group: 'reach',
  title: 'HTTPS, short redirects, sane canonical',
  evidence: {
    level: 'strong',
    scope:
      'Crawlers follow redirects and canonicals to choose which URL to keep',
    sourceIds: [],
  },
  weight: 'medium',
  fixIds: [],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
