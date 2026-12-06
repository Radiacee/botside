import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'agents-files',
  generate: () => ({ ...fixMeta('agents-files'), snippets: {} }),
};
