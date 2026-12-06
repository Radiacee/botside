import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'organization-jsonld',
  generate: () => ({ ...fixMeta('organization-jsonld'), snippets: {} }),
};
