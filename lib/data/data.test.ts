import { describe, expect, it } from 'vitest';
import { PLATFORMS, SOURCE_IDS, type SourceId } from '@/lib/ids';
import { AI_BOTS, type AiBot } from './ai-bots';
import { PLATFORM_MANAGED } from './platform-managed';
import { SOURCES } from './sources';

/* AI_BOTS against the spec's Appendix A crawler table */

type Tag = 'doc' | 'search';

// Each row in the table's own words: token, operator, class, honours robots.txt, source, tag.
const CRAWLER_TABLE: readonly [
  string,
  string,
  string,
  string,
  SourceId,
  Tag,
][] = [
  ['GPTBot', 'OpenAI', 'training', 'yes', 'openai-bots', 'search'],
  ['OAI-SearchBot', 'OpenAI', 'search index', 'yes', 'openai-bots', 'search'],
  [
    'ChatGPT-User',
    'OpenAI',
    'user-triggered',
    'rules may not apply',
    'openai-bots',
    'search',
  ],
  ['ClaudeBot', 'Anthropic', 'training', 'yes', 'anthropic-bots', 'doc'],
  [
    'Claude-SearchBot',
    'Anthropic',
    'search index',
    'yes',
    'anthropic-bots',
    'doc',
  ],
  [
    'Claude-User',
    'Anthropic',
    'user-triggered',
    'yes',
    'anthropic-bots',
    'doc',
  ],
  [
    'PerplexityBot',
    'Perplexity',
    'search index',
    'yes',
    'perplexity-bots',
    'search',
  ],
  [
    'Perplexity-User',
    'Perplexity',
    'user-triggered',
    'generally ignores',
    'perplexity-bots',
    'search',
  ],
  [
    'Googlebot',
    'Google',
    'search index (feeds AI features)',
    'yes',
    'google-crawlers',
    'search',
  ],
  [
    'Google-Extended',
    'Google',
    'control token (not a crawler)',
    'n/a',
    'google-crawlers',
    'search',
  ],
  [
    'Google-Agent',
    'Google',
    'user-triggered',
    'generally ignores',
    'google-user-fetchers',
    'search',
  ],
  [
    'bingbot',
    'Microsoft',
    'search index (grounds Copilot)',
    'yes',
    'bing-ai-controls',
    'search',
  ],
  ['Applebot', 'Apple', 'search', 'yes', 'apple-bots', 'search'],
  [
    'Applebot-Extended',
    'Apple',
    'control token',
    'n/a',
    'apple-bots',
    'search',
  ],
  [
    'meta-externalagent',
    'Meta',
    'training and indexing',
    'yes',
    'meta-bots',
    'search',
  ],
  ['meta-webindexer', 'Meta', 'search index', 'yes', 'meta-bots', 'search'],
  [
    'meta-externalfetcher',
    'Meta',
    'user-triggered',
    'may bypass',
    'meta-bots',
    'search',
  ],
  ['Amazonbot', 'Amazon', 'may train', 'yes', 'amazon-bots', 'search'],
  ['Amzn-SearchBot', 'Amazon', 'search index', 'yes', 'amazon-bots', 'search'],
  [
    'Amzn-User',
    'Amazon',
    'user-triggered',
    'may not follow all',
    'amazon-bots',
    'search',
  ],
  [
    'DuckAssistBot',
    'DuckDuckGo',
    'live fetch for AI answers',
    'yes',
    'duckduckgo-bots',
    'search',
  ],
  [
    'MistralAI-User',
    'Mistral',
    'user-triggered',
    'yes',
    'mistral-bots',
    'search',
  ],
  [
    'MistralAI-Index',
    'Mistral',
    'search index',
    'not stated',
    'mistral-bots',
    'search',
  ],
  [
    'CCBot',
    'Common Crawl',
    'open corpus (training use)',
    'yes',
    'commoncrawl-bot',
    'search',
  ],
];

// The brief's mapping from the table's class wording, without its notes in parentheses.
const CLASSES: Record<string, AiBot['class']> = {
  'search index': 'search',
  search: 'search',
  'live fetch for AI answers': 'search',
  'user-triggered': 'user',
  training: 'training',
  'training and indexing': 'training',
  'may train': 'training',
  'open corpus': 'training',
  'control token': 'control',
};

// The brief's mapping from the table's robots.txt wording. Control tokens ("n/a") are 'yes'.
const HONOURS: Record<string, AiBot['honoursRobots']> = {
  yes: 'yes',
  'rules may not apply': 'partial',
  'may not follow all': 'partial',
  'may bypass': 'partial',
  'generally ignores': 'no',
  'not stated': 'unknown',
};

function classFor(wording: string): AiBot['class'] {
  const botClass = CLASSES[wording.replace(/\s*\(.*\)$/, '')];
  if (!botClass) throw new Error(`No class for "${wording}"`);
  return botClass;
}

function honoursFor(
  wording: string,
  botClass: AiBot['class'],
): AiBot['honoursRobots'] {
  if (botClass === 'control') return 'yes';
  const honours = HONOURS[wording];
  if (!honours) throw new Error(`No robots.txt behaviour for "${wording}"`);
  return honours;
}

describe('AI_BOTS', () => {
  it('holds exactly the 24 tokens of the crawler table, in its order', () => {
    const tokens = AI_BOTS.map((bot) => bot.token);
    expect(tokens).toEqual(CRAWLER_TABLE.map(([token]) => token));
    expect(new Set(tokens).size).toBe(24);
  });

  it.each(CRAWLER_TABLE)(
    'describes %s as the table does',
    (token, operator, classWording, robotsWording, sourceId, tag) => {
      const botClass = classFor(classWording);
      expect(AI_BOTS.find((bot) => bot.token === token)).toEqual({
        token,
        operator,
        class: botClass,
        honoursRobots: honoursFor(robotsWording, botClass),
        core: token === 'Googlebot' || token === 'bingbot',
        sourceId,
        verified: tag,
      });
    },
  );

  it('marks only Googlebot and bingbot as core', () => {
    expect(AI_BOTS.filter((bot) => bot.core).map((bot) => bot.token)).toEqual([
      'Googlebot',
      'bingbot',
    ]);
  });

  it('cites a listed source whose confidence matches the row tag', () => {
    for (const bot of AI_BOTS) {
      expect(SOURCES[bot.sourceId], bot.token).toBeDefined();
      expect(SOURCES[bot.sourceId].confidence, bot.token).toBe(bot.verified);
    }
  });
});

/* SOURCES against the spec's Appendices A and C and the M1 plan */

// Every source in SOURCE_IDS order: id, URL and tag. The tag is `doc` only for the pages
// behind facts the spec tags [doc] or [pkg]; every other source is a search summary.
const SOURCE_TABLE: readonly [SourceId, string, Tag][] = [
  [
    'ahrefs-schema-study',
    'https://ahrefs.com/blog/schema-ai-citations/',
    'search',
  ],
  ['ahrefs-llms-study', 'https://ahrefs.com/blog/llmstxt-study/', 'search'],
  ['seranking-llms-study', 'https://seranking.com/blog/llms-txt/', 'search'],
  ['searchviu-jsonld-test', 'https://www.searchviu.com/en/?p=8563', 'search'],
  [
    'vercel-ai-crawler',
    'https://vercel.com/blog/the-rise-of-the-ai-crawler',
    'search',
  ],
  [
    'google-ai-features',
    'https://developers.google.com/search/docs/appearance/ai-features',
    'search',
  ],
  [
    'google-merchant-listing',
    'https://developers.google.com/search/docs/appearance/structured-data/merchant-listing',
    'search',
  ],
  ['rfc9309', 'https://www.rfc-editor.org/rfc/rfc9309', 'search'],
  ['sitemaps-protocol', 'https://www.sitemaps.org/protocol.html', 'search'],
  [
    'next-html-limited-bots',
    'https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots',
    'search',
  ],
  [
    'shopify-agents-md',
    'https://shopify.dev/docs/storefronts/themes/architecture/templates/agents-md-liquid',
    'doc',
  ],
  ['shopify-ucp-profiles', 'https://shopify.dev/docs/agents/profiles', 'doc'],
  [
    'shopify-structured-data',
    'https://shopify.dev/docs/api/liquid/filters/structured_data',
    'doc',
  ],
  [
    'shopify-robots',
    'https://shopify.dev/docs/storefronts/themes/seo/robots-txt',
    'doc',
  ],
  [
    'shopify-ajax-product',
    'https://shopify.dev/docs/api/ajax/reference/product',
    'doc',
  ],
  [
    'shopify-metafields',
    'https://shopify.dev/docs/apps/build/metafields/list-of-standard-definitions',
    'doc',
  ],
  [
    'shopify-readiness-scanner',
    'https://commerce-readiness.shopify.io/',
    'search',
  ],
  [
    'cloudflare-content-signals',
    'https://blog.cloudflare.com/content-signals-policy/',
    'search',
  ],
  [
    'cloudflare-markdown-agents',
    'https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/',
    'search',
  ],
  [
    'cloudflare-agent-readiness',
    'https://blog.cloudflare.com/agent-readiness/',
    'search',
  ],
  [
    'webflow-llms-txt',
    'https://webflow.com/updates/introducing-llmstxt',
    'search',
  ],
  [
    'wordpress-robots-filter',
    'https://developer.wordpress.org/reference/hooks/robots_txt/',
    'search',
  ],
  [
    'agencyanalytics-benchmarks',
    'https://agencyanalytics.com/blog/agency-benchmarks-2026-ai-search',
    'search',
  ],
  ['openai-bots', 'https://developers.openai.com/api/docs/bots', 'search'],
  ['anthropic-bots', 'https://support.claude.com/en/articles/8896518', 'doc'],
  ['perplexity-bots', 'https://docs.perplexity.ai/guides/bots', 'search'],
  [
    'google-crawlers',
    'https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers',
    'search',
  ],
  [
    'google-user-fetchers',
    'https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers',
    'search',
  ],
  [
    'bing-ai-controls',
    'https://blogs.bing.com/webmaster/september-2023/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat',
    'search',
  ],
  ['apple-bots', 'https://support.apple.com/en-us/119829', 'search'],
  [
    'meta-bots',
    'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers',
    'search',
  ],
  ['amazon-bots', 'https://developer.amazon.com/amazonbot', 'search'],
  [
    'duckduckgo-bots',
    'https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot',
    'search',
  ],
  ['mistral-bots', 'https://docs.mistral.ai/robots', 'search'],
  ['commoncrawl-bot', 'https://commoncrawl.org/ccbot', 'search'],
];

describe('SOURCES', () => {
  it('has an entry for every source id and nothing else', () => {
    expect(Object.keys(SOURCES)).toEqual([...SOURCE_IDS]);
    expect(SOURCE_TABLE.map(([id]) => id)).toEqual([...SOURCE_IDS]);
  });

  it.each(SOURCE_TABLE)('cites %s at %s (%s)', (id, url, tag) => {
    expect(SOURCES[id]).toMatchObject({ url, confidence: tag });
  });

  it('gives every source a title, a publisher and an https URL', () => {
    for (const id of SOURCE_IDS) {
      const source = SOURCES[id];
      expect(source.title.trim(), id).not.toBe('');
      expect(source.publisher.trim(), id).not.toBe('');
      expect(new URL(source.url).protocol, id).toBe('https:');
    }
  });

  it('uses every URL once', () => {
    const urls = SOURCE_IDS.map((id) => SOURCES[id].url);
    expect(new Set(urls).size).toBe(urls.length);
  });
});

/* PLATFORM_MANAGED */

describe('PLATFORM_MANAGED', () => {
  it('lists what Shopify manages: the sitemap, the UCP profile and the discovery files', () => {
    const shopify = PLATFORM_MANAGED.shopify;
    expect(shopify.map((managed) => managed.checkId)).toEqual([
      'reach.sitemap',
      'agents.ucp-profile',
      'agents.discovery-files',
    ]);
    for (const managed of shopify) {
      expect(managed.note.trim(), managed.checkId).not.toBe('');
    }
  });

  it('lists nothing for the other platforms', () => {
    expect(Object.keys(PLATFORM_MANAGED).sort()).toEqual([...PLATFORMS].sort());
    for (const platform of PLATFORMS) {
      if (platform !== 'shopify') {
        expect(PLATFORM_MANAGED[platform], platform).toEqual([]);
      }
    }
  });
});
