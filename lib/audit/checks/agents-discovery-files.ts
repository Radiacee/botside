import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'agents.discovery-files',
  group: 'agents',
  title: 'llms.txt and agents.md',
  evidence: {
    level: 'unproven',
    scope:
      'Studies found most llms.txt files are never fetched and no link to AI citations',
    sourceIds: [
      'ahrefs-llms-study',
      'seranking-llms-study',
      'shopify-agents-md',
    ],
  },
  weight: 'none',
  fixIds: ['agents-files'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
