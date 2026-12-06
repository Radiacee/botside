import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'next-metadata-in-head',
  generate: () => ({ ...fixMeta('next-metadata-in-head'), snippets: {} }),
};
