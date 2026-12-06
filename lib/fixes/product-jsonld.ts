import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'product-jsonld',
  generate: () => ({ ...fixMeta('product-jsonld'), snippets: {} }),
};
