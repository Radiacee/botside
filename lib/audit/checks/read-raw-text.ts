import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'read.raw-text',
  group: 'read',
  title: 'Content is in the raw HTML',
  evidence: {
    level: 'strong',
    scope: 'AI crawlers fetch HTML and do not run JavaScript',
    sourceIds: ['vercel-ai-crawler'],
  },
  weight: 'critical',
  fixIds: ['app-shell-ssr'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
