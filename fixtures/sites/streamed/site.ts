import type { SiteDefinition } from '../../server';

// A Next.js App Router site: Next.js names itself on every response.
export const site: SiteDefinition = {
  defaultHeaders: { 'x-powered-by': 'Next.js' },
};
