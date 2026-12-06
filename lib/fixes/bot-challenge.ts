import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'bot-challenge',
  generate: () => ({ ...fixMeta('bot-challenge'), snippets: {} }),
};
