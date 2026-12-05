import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'read.metadata-in-head',
  group: 'read',
  title: 'Metadata is in the head',
  evidence: {
    level: 'strong',
    scope:
      'Crawlers and link previews read the title and description from the head',
    sourceIds: ['next-html-limited-bots'],
  },
  weight: 'medium',
  fixIds: ['meta-open-graph', 'next-metadata-in-head'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
