import type { CheckDefinition } from '../../types';

export const check: CheckDefinition = {
  id: 'agents.markdown-negotiation',
  group: 'agents',
  title: 'Markdown for agents',
  evidence: {
    level: 'emerging',
    scope: "Cloudflare's Markdown for Agents; used by some coding agents",
    sourceIds: ['cloudflare-markdown-agents'],
  },
  weight: 'none',
  fixIds: [],
  run: () => ({ status: 'unknown', summary: 'Not implemented yet.' }),
};
