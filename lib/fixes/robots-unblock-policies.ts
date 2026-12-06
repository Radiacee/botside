import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'robots-unblock-policies',
  generate: () => ({ ...fixMeta('robots-unblock-policies'), snippets: {} }),
};
