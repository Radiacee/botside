import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'meta-open-graph',
  generate: () => ({ ...fixMeta('meta-open-graph'), snippets: {} }),
};
