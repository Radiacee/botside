import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'app-shell-ssr',
  generate: () => ({ ...fixMeta('app-shell-ssr'), snippets: {} }),
};
