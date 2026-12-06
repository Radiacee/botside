import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'sitemap',
  generate: () => ({ ...fixMeta('sitemap'), snippets: {} }),
};
