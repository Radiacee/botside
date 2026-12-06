import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'noindex-removal',
  generate: () => ({ ...fixMeta('noindex-removal'), snippets: {} }),
};
