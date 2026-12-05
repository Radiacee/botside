import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'google.jsonld-valid',
  group: 'google',
  title: 'Structured data parses',
  evidence: {
    level: 'strong',
    scope: 'Invalid JSON-LD is ignored by every consumer',
    sourceIds: ['google-merchant-listing'],
  },
  weight: 'none',
  fixIds: ['product-jsonld'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
