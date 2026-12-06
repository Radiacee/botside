export const PLATFORMS = [
  'shopify',
  'wordpress',
  'webflow',
  'nextjs',
  'html',
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const GROUPS = ['reach', 'read', 'google', 'agents'] as const;
export type Group = (typeof GROUPS)[number];

export const CHECK_IDS = [
  'reach.fetch',
  'reach.robots-ai',
  'reach.indexability',
  'reach.sitemap',
  'reach.redirects-canonical',
  'reach.content-signals',
  'read.raw-text',
  'read.key-facts',
  'read.reviews-visible',
  'read.metadata-in-head',
  'read.semantic-html',
  'google.jsonld-valid',
  'google.product-listing',
  'google.product-recommended',
  'google.organization',
  'agents.ucp-profile',
  'agents.discovery-files',
  'agents.markdown-negotiation',
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export const FIX_IDS = [
  'robots-ai-rules',
  'robots-unblock-policies',
  'product-jsonld',
  'organization-jsonld',
  'meta-open-graph',
  'reviews-server-rendered',
  'next-metadata-in-head',
  'agents-files',
  'noindex-removal',
  'sitemap',
  'app-shell-ssr',
  'bot-challenge',
  'content-signals',
  'semantic-html',
] as const;
export type FixId = (typeof FIX_IDS)[number];

export const FETCH_IDS = [
  'robots',
  'page',
  'sitemap',
  'llms',
  'agentsMd',
  'ucp',
  'markdown',
  'productsJson',
  'productPage',
] as const;
export type FetchId = (typeof FETCH_IDS)[number];

export const SOURCE_IDS = [
  'ahrefs-schema-study',
  'ahrefs-llms-study',
  'seranking-llms-study',
  'searchviu-jsonld-test',
  'vercel-ai-crawler',
  'google-ai-features',
  'google-merchant-listing',
  'rfc9309',
  'sitemaps-protocol',
  'next-html-limited-bots',
  'shopify-agents-md',
  'shopify-ucp-profiles',
  'shopify-structured-data',
  'shopify-robots',
  'shopify-ajax-product',
  'shopify-metafields',
  'shopify-readiness-scanner',
  'cloudflare-content-signals',
  'cloudflare-markdown-agents',
  'cloudflare-agent-readiness',
  'webflow-llms-txt',
  'wordpress-robots-filter',
  'agencyanalytics-benchmarks',
  'openai-bots',
  'anthropic-bots',
  'perplexity-bots',
  'google-crawlers',
  'google-user-fetchers',
  'bing-ai-controls',
  'apple-bots',
  'meta-bots',
  'amazon-bots',
  'duckduckgo-bots',
  'mistral-bots',
  'commoncrawl-bot',
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const CATALOG_GAP_IDS = [
  'thin-description',
  'single-image',
  'missing-sku',
  'missing-vendor',
  'missing-product-type',
  'missing-barcode',
] as const;
export type CatalogGapId = (typeof CATALOG_GAP_IDS)[number];
