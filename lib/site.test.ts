import { describe, expect, it } from 'vitest';
import { BOT_TOKEN, botUserAgent, repoUrl, selfOrigins, siteUrl } from './site';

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

describe('selfOrigins', () => {
  it('is the site URL alone when no Vercel host is set', () => {
    expect(selfOrigins({})).toEqual(['http://localhost:3000']);
  });

  it('adds the Vercel hosts, without duplicates, after the site URL', () => {
    expect(
      selfOrigins({
        BOTSIDE_SITE_URL: 'https://botside.example/',
        VERCEL_PROJECT_PRODUCTION_URL: 'botside.example',
        VERCEL_URL: 'botside-abc123.vercel.app',
        VERCEL_BRANCH_URL: 'botside-git-main.vercel.app',
      }),
    ).toEqual([
      'https://botside.example',
      'https://botside-abc123.vercel.app',
      'https://botside-git-main.vercel.app',
    ]);
  });

  it('ignores a Vercel value that is not a bare host name', () => {
    expect(
      selfOrigins({
        VERCEL_URL: 'a.example/path',
        VERCEL_BRANCH_URL: 'user@b.example',
      }),
    ).toEqual(['http://localhost:3000']);
  });
});

describe('repoUrl', () => {
  it('is null when BOTSIDE_REPO_URL is unset', () => {
    expect(repoUrl({})).toBeNull();
  });

  it('is BOTSIDE_REPO_URL when it is an https URL without credentials', () => {
    expect(repoUrl({ BOTSIDE_REPO_URL: 'https://code.example/botside' })).toBe(
      'https://code.example/botside',
    );
  });

  it('is null for anything else', () => {
    for (const bad of [
      'http://code.example/x',
      'javascript:alert(1)',
      'not a url',
      'https://user:pw@code.example/x',
    ]) {
      expect(repoUrl({ BOTSIDE_REPO_URL: bad })).toBeNull();
    }
  });
});
