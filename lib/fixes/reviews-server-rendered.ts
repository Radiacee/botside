import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'reviews-server-rendered',
  generate: () => ({ ...fixMeta('reviews-server-rendered'), snippets: {} }),
};
