import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'google.product-listing',
  group: 'google',
  title: 'Eligible for Google merchant listings',
  evidence: {
    level: 'required',
    scope: 'Required by Google for merchant listings',
    sourceIds: ['google-merchant-listing', 'ahrefs-schema-study'],
  },
  weight: 'none',
  fixIds: ['product-jsonld'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
