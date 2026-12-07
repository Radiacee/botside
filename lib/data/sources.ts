import type { SourceId } from '../ids';

/** A published page that Botside cites. */
export interface Source {
  title: string;
  publisher: string;
  url: string;
  /** `doc`: primary documentation, as the spec tags it; `search`: a search summary, to re-verify. */
  confidence: 'doc' | 'search';
}

/**
 * Every source Botside cites, from the spec's Appendices A and C; the M1 plan gives the
 * `next-html-limited-bots` and `sitemaps-protocol` URLs. `confidence` is `doc` only where
 * the spec tags the fact [doc] or [pkg], with one ruled exception: `rfc9309` is `doc`
 * although Appendix C leaves it unmarked, because the standard is the primary document and
 * the robots parser is tested against the RFC's own examples (docs/decisions.md, M3 Task 3).
 */
export const SOURCES: Record<SourceId, Source> = {
  'ahrefs-schema-study': {
    title: 'Schema markup and AI citations',
    publisher: 'Ahrefs',
    url: 'https://ahrefs.com/blog/schema-ai-citations/',
    confidence: 'search',
  },
  'ahrefs-llms-study': {
    title: 'llms.txt log study',
    publisher: 'Ahrefs',
    url: 'https://ahrefs.com/blog/llmstxt-study/',
    confidence: 'search',
  },
  'seranking-llms-study': {
    title: 'llms.txt study',
    publisher: 'SE Ranking',
    url: 'https://seranking.com/blog/llms-txt/',
    confidence: 'search',
  },
  'searchviu-jsonld-test': {
    title: 'Test: do AI assistants read prices that exist only in JSON-LD?',
    publisher: 'searchVIU',
    url: 'https://www.searchviu.com/en/?p=8563',
    confidence: 'search',
  },
  'vercel-ai-crawler': {
    title: 'The rise of the AI crawler',
    publisher: 'Vercel',
    url: 'https://vercel.com/blog/the-rise-of-the-ai-crawler',
    confidence: 'search',
  },
  'google-ai-features': {
    title: 'AI features and your website',
    publisher: 'Google Search Central',
    url: 'https://developers.google.com/search/docs/appearance/ai-features',
    confidence: 'search',
  },
  'google-merchant-listing': {
    title: 'Merchant listing structured data',
    publisher: 'Google Search Central',
    url: 'https://developers.google.com/search/docs/appearance/structured-data/merchant-listing',
    confidence: 'search',
  },
  rfc9309: {
    title: 'RFC 9309: Robots Exclusion Protocol',
    publisher: 'IETF',
    url: 'https://www.rfc-editor.org/rfc/rfc9309',
    confidence: 'doc',
  },
  'sitemaps-protocol': {
    title: 'Sitemap protocol',
    publisher: 'sitemaps.org',
    url: 'https://www.sitemaps.org/protocol.html',
    confidence: 'search',
  },
  'next-html-limited-bots': {
    title: 'htmlLimitedBots',
    publisher: 'Next.js',
    url: 'https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots',
    confidence: 'search',
  },
  'shopify-agents-md': {
    title: 'agents.md.liquid',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/storefronts/themes/architecture/templates/agents-md-liquid',
    confidence: 'doc',
  },
  'shopify-ucp-profiles': {
    title: 'Agent profiles and UCP',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/agents/profiles',
    confidence: 'doc',
  },
  'shopify-structured-data': {
    title: 'structured_data filter',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/api/liquid/filters/structured_data',
    confidence: 'doc',
  },
  'shopify-robots': {
    title: 'Customize robots.txt',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/storefronts/themes/seo/robots-txt',
    confidence: 'doc',
  },
  'shopify-ajax-product': {
    title: 'Ajax product API',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/api/ajax/reference/product',
    confidence: 'doc',
  },
  'shopify-metafields': {
    title: 'Standard metafield definitions',
    publisher: 'Shopify',
    url: 'https://shopify.dev/docs/apps/build/metafields/list-of-standard-definitions',
    confidence: 'doc',
  },
  'shopify-readiness-scanner': {
    title: 'Agentic commerce readiness scanner',
    publisher: 'Shopify',
    url: 'https://commerce-readiness.shopify.io/',
    confidence: 'search',
  },
  'cloudflare-content-signals': {
    title: 'Content Signals',
    publisher: 'Cloudflare',
    url: 'https://blog.cloudflare.com/content-signals-policy/',
    confidence: 'search',
  },
  'cloudflare-markdown-agents': {
    title: 'Markdown for Agents',
    publisher: 'Cloudflare',
    url: 'https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/',
    confidence: 'search',
  },
  'cloudflare-agent-readiness': {
    title: 'Agent readiness',
    publisher: 'Cloudflare',
    url: 'https://blog.cloudflare.com/agent-readiness/',
    confidence: 'search',
  },
  'webflow-llms-txt': {
    title: 'Introducing llms.txt',
    publisher: 'Webflow',
    url: 'https://webflow.com/updates/introducing-llmstxt',
    confidence: 'search',
  },
  'wordpress-robots-filter': {
    title: 'robots_txt hook',
    publisher: 'WordPress Developer Resources',
    url: 'https://developer.wordpress.org/reference/hooks/robots_txt/',
    confidence: 'search',
  },
  'agencyanalytics-benchmarks': {
    title: '2026 agency benchmarks',
    publisher: 'AgencyAnalytics',
    url: 'https://agencyanalytics.com/blog/agency-benchmarks-2026-ai-search',
    confidence: 'search',
  },
  'openai-bots': {
    title: 'OpenAI crawlers',
    publisher: 'OpenAI',
    url: 'https://developers.openai.com/api/docs/bots',
    confidence: 'search',
  },
  'anthropic-bots': {
    title: 'Anthropic crawlers',
    publisher: 'Anthropic',
    url: 'https://support.claude.com/en/articles/8896518',
    confidence: 'doc',
  },
  'perplexity-bots': {
    title: 'Perplexity crawlers',
    publisher: 'Perplexity',
    url: 'https://docs.perplexity.ai/guides/bots',
    confidence: 'search',
  },
  'google-crawlers': {
    title: 'Google common crawlers',
    publisher: 'Google',
    url: 'https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers',
    confidence: 'search',
  },
  'google-user-fetchers': {
    title: 'Google user-triggered fetchers',
    publisher: 'Google',
    url: 'https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers',
    confidence: 'search',
  },
  'bing-ai-controls': {
    title:
      'Announcing new options for webmasters to control usage of their content in Bing Chat',
    publisher: 'Microsoft Bing',
    url: 'https://blogs.bing.com/webmaster/september-2023/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat',
    confidence: 'search',
  },
  'apple-bots': {
    title: 'Apple crawlers',
    publisher: 'Apple',
    url: 'https://support.apple.com/en-us/119829',
    confidence: 'search',
  },
  'meta-bots': {
    title: 'Meta web crawlers',
    publisher: 'Meta',
    url: 'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers',
    confidence: 'search',
  },
  'amazon-bots': {
    title: 'Amazonbot',
    publisher: 'Amazon',
    url: 'https://developer.amazon.com/amazonbot',
    confidence: 'search',
  },
  'duckduckgo-bots': {
    title: 'DuckAssistBot',
    publisher: 'DuckDuckGo',
    url: 'https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot',
    confidence: 'search',
  },
  'mistral-bots': {
    title: 'Mistral crawlers',
    publisher: 'Mistral',
    url: 'https://docs.mistral.ai/robots',
    confidence: 'search',
  },
  'commoncrawl-bot': {
    title: 'CCBot',
    publisher: 'Common Crawl',
    url: 'https://commoncrawl.org/ccbot',
    confidence: 'search',
  },
};
