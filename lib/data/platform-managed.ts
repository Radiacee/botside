import type { CheckId, Platform } from '../ids';

/** A check whose subject the platform takes care of, and the note the report shows. */
export interface ManagedNote {
  checkId: CheckId;
  note: string;
}

/** What each platform manages natively, for the report's "Handled for you" section. */
export const PLATFORM_MANAGED: Record<Platform, ManagedNote[]> = {
  shopify: [
    {
      checkId: 'reach.sitemap',
      note: 'Shopify generates the store sitemap.',
    },
    {
      checkId: 'agents.ucp-profile',
      note: "Shopify serves the store's Universal Commerce Protocol profile at /.well-known/ucp.",
    },
    {
      checkId: 'agents.discovery-files',
      note: 'Shopify serves /agents.md, with /llms.txt and /llms-full.txt mirroring it by default. A theme can customise it with templates/agents.md.liquid.',
    },
  ],
  wordpress: [],
  webflow: [],
  nextjs: [],
  html: [],
};
