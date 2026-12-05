import { describe, expect, it } from 'vitest';
import { BOT_TOKEN, botUserAgent, siteUrl } from './site';

describe('siteUrl', () => {
  it('uses BOTSIDE_SITE_URL without a trailing slash', () => {
    expect(siteUrl({ BOTSIDE_SITE_URL: 'https://b.example/' })).toBe(
      'https://b.example',
    );
  });

  it('prefers BOTSIDE_SITE_URL over the Vercel production URL', () => {
    expect(
      siteUrl({
        BOTSIDE_SITE_URL: 'https://b.example',
        VERCEL_PROJECT_PRODUCTION_URL: 'b.vercel.app',
      }),
    ).toBe('https://b.example');
  });

  it('falls back to the Vercel production URL', () => {
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'b.vercel.app' })).toBe(
      'https://b.vercel.app',
    );
  });

  it('defaults to localhost', () => {
    expect(siteUrl({})).toBe('http://localhost:3000');
  });
});

describe('botUserAgent', () => {
  it('names BotsideBot and links to the bot page', () => {
    expect(botUserAgent('https://botside.example')).toBe(
      'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)',
    );
  });

  it('carries the bot token', () => {
    expect(BOT_TOKEN).toBe('BotsideBot');
    expect(botUserAgent('https://botside.example')).toContain(
      `${BOT_TOKEN}/1.0`,
    );
  });
});
