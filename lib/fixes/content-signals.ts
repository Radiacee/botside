import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'content-signals',
  generate: () => ({ ...fixMeta('content-signals'), snippets: {} }),
};
