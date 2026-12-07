export const LIMITS = {
  maxRequests: 10,
  requestTimeoutMs: 8_000,
  totalBudgetMs: 25_000,
  maxRedirects: 5,
  fetchConcurrency: 4,
  maxHtmlBytes: 2 * 1024 * 1024,
  maxAuxBytes: 512 * 1024,
  maxUrlLength: 2_048,
  botViewMaxChars: 8_000,
} as const;
export const THRESHOLDS = {
  shellMaxWords: 25,
  thinTextWords: 150,
  maxRedirectsOk: 2,
  altCoverageMin: 0.8,
  labelCoverageMin: 0.8,
  coverageFloor: 0.6,
  criticalCap: 49,
} as const;
export const WEIGHT_VALUES = {
  critical: 8,
  high: 5,
  medium: 3,
  low: 1,
  none: 0,
} as const;
export const STATUS_VALUES = { pass: 1, warn: 0.5, fail: 0 } as const;
export const RATE = {
  perIpScans: 10,
  perHostScans: 6,
  windowMs: 600_000,
  concurrency: 4,
  rescanCooldownMs: 60_000,
} as const;
export const CACHE = {
  reportTtlSeconds: 86_400,
  shortTtlSeconds: 600,
  keyPrefix: 'report:v1:',
  catalogKeyPrefix: 'catalog:v1:',
  summaryKeyPrefix: 'summary:v1:',
  maxMemoryEntries: 200,
} as const;
export const MCP = {
  maxBodyBytes: 64 * 1024,
  maxDetailsPerCheck: 12,
  serverName: 'botside',
  serverVersion: '0.1.0',
} as const;
export const EXPLAIN = {
  perIpPerWindow: 5,
  timeoutMs: 20_000,
  maxOutputTokens: 4_000,
  maxChars: 1_200,
  defaultModel: 'anthropic/claude-opus-5.5',
} as const;
export const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
  'msclkid',
] as const;
export const CATALOG = {
  maxProducts: 50,
  maxDetails: 10,
  maxRequests: 12,
  totalBudgetMs: 20_000,
  thinDescriptionWords: 30,
  maxTitleChars: 120,
} as const;
export const EXPORT = { botViewChars: 1_200, maxDetailsPerCheck: 12 } as const;
export const AUTHOR = {
  hireUrl: 'https://daveloper.space',
  name: 'Daev',
} as const;
