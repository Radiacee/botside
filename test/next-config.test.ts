import { describe, expect, it } from 'vitest';
import { HTML_LIMITED_BOTS_PATTERN } from '@/lib/fixes/next-metadata-in-head';
import { BOT_TOKEN, botUserAgent } from '@/lib/site';
import nextConfig from '../next.config';

// Botside takes its own `next-metadata-in-head` fix: the user agents it names get the
// metadata in <head> even from a cold server (facts K4 and K5 of the Milestone 5 plan).
describe('htmlLimitedBots', () => {
  const pattern = nextConfig.htmlLimitedBots;

  it('is BotsideBot, then the pattern the fix prints', () => {
    expect(pattern).toBeInstanceOf(RegExp);
    expect(pattern?.source).toBe(`${BOT_TOKEN}|${HTML_LIMITED_BOTS_PATTERN}`);
  });

  // Next.js takes the source and compiles it with the i flag when it renders; its build-time
  // route matcher may not (calibration list, Milestone 5).
  const served = new RegExp(pattern?.source ?? '(?!)', 'i');

  it("matches Botside's own user agent", () => {
    expect(served.test(botUserAgent('https://botside.example'))).toBe(true);
  });

  it.each([
    'GPTBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'ClaudeBot',
    'Claude-SearchBot',
    'Claude-User',
    'PerplexityBot',
    'Perplexity-User',
    'bingbot',
    'Applebot',
    'DuckAssistBot',
    'CCBot',
    'Twitterbot',
  ])('matches %s', (token) => {
    expect(served.test(`Mozilla/5.0 (compatible; ${token}/1.0)`)).toBe(true);
  });

  it('leaves browsers and Googlebot to streamed metadata', () => {
    expect(
      served.test(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      ),
    ).toBe(false);
    expect(
      served.test(
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      ),
    ).toBe(false);
  });
});
