import type { SourceId } from '../ids';

/**
 * What a token is for: `search` indexes or fetches for AI answers, `user` fetches when a
 * person asks, `training` collects data for models, `control` is a robots.txt token that
 * no crawler sends.
 */
export type BotClass = 'search' | 'user' | 'training' | 'control';

export interface AiBot {
  token: string;
  operator: string;
  class: BotClass;
  /** Whether the operator says the bot follows robots.txt (control tokens: `yes`). */
  honoursRobots: 'yes' | 'partial' | 'no' | 'unknown';
  /** A search crawler whose block fails the robots check on its own. */
  core: boolean;
  sourceId: SourceId;
  /** The spec's confidence tag for the row. */
  verified: 'doc' | 'search';
}

/**
 * The AI crawler tokens of the spec's Appendix A, in its order. Comments quote the
 * table where its wording maps onto a different value.
 */
export const AI_BOTS: readonly AiBot[] = [
  {
    token: 'GPTBot',
    operator: 'OpenAI',
    class: 'training',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'openai-bots',
    verified: 'search',
  },
  {
    token: 'OAI-SearchBot',
    operator: 'OpenAI',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'openai-bots',
    verified: 'search',
  },
  {
    token: 'ChatGPT-User',
    operator: 'OpenAI',
    class: 'user',
    honoursRobots: 'partial', // "rules may not apply"
    core: false,
    sourceId: 'openai-bots',
    verified: 'search',
  },
  {
    token: 'ClaudeBot',
    operator: 'Anthropic',
    class: 'training',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'anthropic-bots',
    verified: 'doc',
  },
  {
    token: 'Claude-SearchBot',
    operator: 'Anthropic',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'anthropic-bots',
    verified: 'doc',
  },
  {
    token: 'Claude-User',
    operator: 'Anthropic',
    class: 'user',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'anthropic-bots',
    verified: 'doc',
  },
  {
    token: 'PerplexityBot',
    operator: 'Perplexity',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'perplexity-bots',
    verified: 'search',
  },
  {
    token: 'Perplexity-User',
    operator: 'Perplexity',
    class: 'user',
    honoursRobots: 'no', // "generally ignores"
    core: false,
    sourceId: 'perplexity-bots',
    verified: 'search',
  },
  {
    token: 'Googlebot',
    operator: 'Google',
    class: 'search', // "search index (feeds AI features)"
    honoursRobots: 'yes',
    core: true,
    sourceId: 'google-crawlers',
    verified: 'search',
  },
  {
    token: 'Google-Extended',
    operator: 'Google',
    class: 'control', // "control token (not a crawler)"
    honoursRobots: 'yes', // "n/a"
    core: false,
    sourceId: 'google-crawlers',
    verified: 'search',
  },
  {
    token: 'Google-Agent',
    operator: 'Google',
    class: 'user',
    honoursRobots: 'no', // "generally ignores"
    core: false,
    sourceId: 'google-user-fetchers',
    verified: 'search',
  },
  {
    token: 'bingbot',
    operator: 'Microsoft',
    class: 'search', // "search index (grounds Copilot)"
    honoursRobots: 'yes',
    core: true,
    sourceId: 'bing-ai-controls',
    verified: 'search',
  },
  {
    token: 'Applebot',
    operator: 'Apple',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'apple-bots',
    verified: 'search',
  },
  {
    token: 'Applebot-Extended',
    operator: 'Apple',
    class: 'control',
    honoursRobots: 'yes', // "n/a"
    core: false,
    sourceId: 'apple-bots',
    verified: 'search',
  },
  {
    token: 'meta-externalagent',
    operator: 'Meta',
    class: 'training', // "training and indexing"
    honoursRobots: 'yes',
    core: false,
    sourceId: 'meta-bots',
    verified: 'search',
  },
  {
    token: 'meta-webindexer',
    operator: 'Meta',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'meta-bots',
    verified: 'search',
  },
  {
    token: 'meta-externalfetcher',
    operator: 'Meta',
    class: 'user',
    honoursRobots: 'partial', // "may bypass"
    core: false,
    sourceId: 'meta-bots',
    verified: 'search',
  },
  {
    token: 'Amazonbot',
    operator: 'Amazon',
    class: 'training', // "may train"
    honoursRobots: 'yes',
    core: false,
    sourceId: 'amazon-bots',
    verified: 'search',
  },
  {
    token: 'Amzn-SearchBot',
    operator: 'Amazon',
    class: 'search',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'amazon-bots',
    verified: 'search',
  },
  {
    token: 'Amzn-User',
    operator: 'Amazon',
    class: 'user',
    honoursRobots: 'partial', // "may not follow all"
    core: false,
    sourceId: 'amazon-bots',
    verified: 'search',
  },
  {
    token: 'DuckAssistBot',
    operator: 'DuckDuckGo',
    class: 'search', // "live fetch for AI answers"
    honoursRobots: 'yes',
    core: false,
    sourceId: 'duckduckgo-bots',
    verified: 'search',
  },
  {
    token: 'MistralAI-User',
    operator: 'Mistral',
    class: 'user',
    honoursRobots: 'yes',
    core: false,
    sourceId: 'mistral-bots',
    verified: 'search',
  },
  {
    token: 'MistralAI-Index',
    operator: 'Mistral',
    class: 'search',
    honoursRobots: 'unknown', // "not stated"
    core: false,
    sourceId: 'mistral-bots',
    verified: 'search',
  },
  {
    token: 'CCBot',
    operator: 'Common Crawl',
    class: 'training', // "open corpus (training use)"
    honoursRobots: 'yes',
    core: false,
    sourceId: 'commoncrawl-bot',
    verified: 'search',
  },
];
