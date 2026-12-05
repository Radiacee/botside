import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'reach.content-signals',
  group: 'reach',
  title: 'Content-Signal preferences',
  evidence: {
    level: 'emerging',
    scope: "Cloudflare's Content Signals policy; early adoption",
    sourceIds: ['cloudflare-content-signals'],
  },
  weight: 'none',
  fixIds: ['content-signals'],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
