import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'read.semantic-html',
  group: 'read',
  title: 'Semantic structure',
  evidence: {
    level: 'emerging',
    scope: 'Agents that browse use headings, landmarks and labels to navigate',
    sourceIds: [],
  },
  weight: 'low',
  fixIds: ['semantic-html'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
