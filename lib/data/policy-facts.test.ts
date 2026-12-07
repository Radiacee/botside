import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUTHOR,
  CACHE,
  CATALOG,
  EXPLAIN,
  LIMITS,
  MCP,
  OWN_SITE,
  RATE,
  THRESHOLDS,
  WEIGHT_VALUES,
} from '@/lib/config';
import { BANNED_WORDS } from '@/lib/data/banned-words';
import { BOT_TOKEN } from '@/lib/site';
import { repoPath } from '@/test/helpers/repo';
import { POLICY } from './policy-facts';

describe('POLICY', () => {
  it('holds only positive whole numbers', () => {
    const numbers = Object.entries({ ...POLICY, ...POLICY.weights }).filter(
      ([, value]) => typeof value === 'number',
    );
    expect(numbers.length).toBeGreaterThan(20);
    for (const [name, value] of numbers) {
      expect(Number.isInteger(value), name).toBe(true);
      expect(value, name).toBeGreaterThan(0);
    }
  });

  it('converts the cache and window durations without loss', () => {
    expect(POLICY.cacheHours * 3600).toBe(CACHE.reportTtlSeconds);
    expect(POLICY.shortCacheMinutes * 60).toBe(CACHE.shortTtlSeconds);
    expect(POLICY.windowMinutes * 60_000).toBe(RATE.windowMs);
    expect(POLICY.rescanCooldownSeconds * 1000).toBe(RATE.rescanCooldownMs);
    expect(POLICY.requestTimeoutSeconds * 1000).toBe(LIMITS.requestTimeoutMs);
    expect(POLICY.totalBudgetSeconds * 1000).toBe(LIMITS.totalBudgetMs);
    expect(POLICY.maxHtmlMegabytes * 1024 * 1024).toBe(LIMITS.maxHtmlBytes);
    expect(POLICY.maxAuxKilobytes * 1024).toBe(LIMITS.maxAuxBytes);
    expect(POLICY.coverageFloorPercent / 100).toBe(THRESHOLDS.coverageFloor);
    expect(POLICY.mcpBodyKilobytes * 1024).toBe(MCP.maxBodyBytes);
    expect(POLICY.summaryTimeoutSeconds * 1000).toBe(EXPLAIN.timeoutMs);
  });

  it('takes the counts from the configuration', () => {
    expect(POLICY).toMatchObject({
      maxRequests: LIMITS.maxRequests,
      maxRedirects: LIMITS.maxRedirects,
      botViewChars: LIMITS.botViewMaxChars,
      scansPerClient: RATE.perIpScans,
      scansPerSite: RATE.perHostScans,
      concurrentScans: RATE.concurrency,
      concurrentScansPerClient: RATE.perIpConcurrency,
      catalogProducts: CATALOG.maxProducts,
      catalogDetails: CATALOG.maxDetails,
      catalogRequests: CATALOG.maxRequests,
      summariesPerClient: EXPLAIN.perIpPerWindow,
      thinTextWords: THRESHOLDS.thinTextWords,
      shellWords: THRESHOLDS.shellMaxWords,
      redirectsOk: THRESHOLDS.maxRedirectsOk,
      criticalCap: THRESHOLDS.criticalCap,
      botToken: BOT_TOKEN,
    });
    expect(POLICY.weights).toEqual({
      critical: WEIGHT_VALUES.critical,
      high: WEIGHT_VALUES.high,
      medium: WEIGHT_VALUES.medium,
      low: WEIGHT_VALUES.low,
    });
  });

  it("names the MCP server's version as package.json does", () => {
    const pkg: unknown = JSON.parse(
      readFileSync(repoPath('package.json'), 'utf8'),
    );
    expect(pkg).toMatchObject({ version: MCP.serverVersion });
  });

  it('lets one address hold some but not all of the places', () => {
    expect(Number.isInteger(RATE.perIpConcurrency)).toBe(true);
    expect(RATE.perIpConcurrency).toBeGreaterThanOrEqual(1);
    expect(RATE.perIpConcurrency).toBeLessThanOrEqual(RATE.concurrency - 1);
  });
});

describe("the owner's one-line choices", () => {
  it('keeps AUTHOR.bio to one plain clause', () => {
    const bio: string = AUTHOR.bio;
    expect(bio).toMatch(/^[a-z]/);
    expect(bio).not.toMatch(/\.$/);
    expect(bio.length).toBeGreaterThanOrEqual(60);
    expect(bio.length).toBeLessThanOrEqual(200);
    for (const word of BANNED_WORDS) {
      expect(bio.toLowerCase(), word).not.toContain(word);
    }
    expect(bio).not.toContain('@');
    expect(bio).not.toContain('://');
    expect(bio).not.toContain(AUTHOR.name);
  });

  it('states a Content-Signal line robots.txt can carry', () => {
    expect(OWN_SITE.contentSignal).toMatch(
      /^search=(yes|no), ai-input=(yes|no)(, ai-train=(yes|no))?$/,
    );
  });
});
