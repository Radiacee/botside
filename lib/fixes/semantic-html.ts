import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'semantic-html',
  generate: () => ({ ...fixMeta('semantic-html'), snippets: {} }),
};
