import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'google.product-recommended',
  group: 'google',
  title: 'Recommended product properties',
  evidence: {
    level: 'required',
    scope: 'Recommended by Google for merchant listings',
    sourceIds: ['google-merchant-listing'],
  },
  weight: 'none',
  fixIds: ['product-jsonld'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
