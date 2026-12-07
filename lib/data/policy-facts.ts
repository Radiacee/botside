import {
  CACHE,
  CATALOG,
  EXPLAIN,
  LIMITS,
  MCP,
  RATE,
  THRESHOLDS,
  WEIGHT_VALUES,
} from '../config';
import { BOT_TOKEN } from '../site';

/**
 * The numbers copy may show, in the units it shows them in (U10): every one comes from
 * `lib/config.ts`, so a page never states a limit the code does not keep. `weights` leaves
 * out `none`, which is shown as "never scored", not as a number.
 */
export const POLICY = {
  maxRequests: LIMITS.maxRequests,
  requestTimeoutSeconds: LIMITS.requestTimeoutMs / 1000,
  totalBudgetSeconds: LIMITS.totalBudgetMs / 1000,
  maxRedirects: LIMITS.maxRedirects,
  maxHtmlMegabytes: LIMITS.maxHtmlBytes / (1024 * 1024),
  maxAuxKilobytes: LIMITS.maxAuxBytes / 1024,
  botViewChars: LIMITS.botViewMaxChars,
  cacheHours: CACHE.reportTtlSeconds / 3600,
  shortCacheMinutes: CACHE.shortTtlSeconds / 60,
  windowMinutes: RATE.windowMs / 60_000,
  scansPerClient: RATE.perIpScans,
  scansPerSite: RATE.perHostScans,
  concurrentScans: RATE.concurrency,
  concurrentScansPerClient: RATE.perIpConcurrency,
  rescanCooldownSeconds: RATE.rescanCooldownMs / 1000,
  catalogProducts: CATALOG.maxProducts,
  catalogDetails: CATALOG.maxDetails,
  catalogRequests: CATALOG.maxRequests,
  mcpBodyKilobytes: MCP.maxBodyBytes / 1024,
  summariesPerClient: EXPLAIN.perIpPerWindow,
  summaryTimeoutSeconds: EXPLAIN.timeoutMs / 1000,
  thinTextWords: THRESHOLDS.thinTextWords,
  shellWords: THRESHOLDS.shellMaxWords,
  redirectsOk: THRESHOLDS.maxRedirectsOk,
  criticalCap: THRESHOLDS.criticalCap,
  coverageFloorPercent: Math.round(THRESHOLDS.coverageFloor * 100),
  weights: {
    critical: WEIGHT_VALUES.critical,
    high: WEIGHT_VALUES.high,
    medium: WEIGHT_VALUES.medium,
    low: WEIGHT_VALUES.low,
  },
  botToken: BOT_TOKEN,
} as const;
