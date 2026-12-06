import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'robots-ai-rules',
  generate: () => ({ ...fixMeta('robots-ai-rules'), snippets: {} }),
};
