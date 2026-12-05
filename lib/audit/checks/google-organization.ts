import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'google.organization',
  group: 'google',
  title: 'Organization details',
  evidence: {
    level: 'emerging',
    scope: 'Entity data for the business; no measured effect on AI citations',
    sourceIds: ['ahrefs-schema-study'],
  },
  weight: 'none',
  fixIds: ['organization-jsonld'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
