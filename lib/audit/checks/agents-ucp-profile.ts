import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'agents.ucp-profile',
  group: 'agents',
  title: 'Agentic checkout profile (UCP)',
  evidence: {
    level: 'emerging',
    scope: 'Universal Commerce Protocol; platform-managed on Shopify',
    sourceIds: ['shopify-ucp-profiles'],
  },
  weight: 'none',
  fixIds: [],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
