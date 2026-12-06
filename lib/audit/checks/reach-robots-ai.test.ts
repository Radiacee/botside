import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { parseRobots } from '@/lib/parse/robots';
import { failFetch, makeSnapshot, okFetch } from '@/test/helpers/snapshot';
import { check } from './reach-robots-ai';

const ORIGIN = 'https://healthy.example';
const NON_CORE_SEARCH = AI_BOTS.filter((b) => b.class === 'search' && !b.core);

/** A snapshot whose robots.txt is `text`, audited at `path`. */
function withRobots(text: string, path = '/') {
  return makeSnapshot({
    input: { url: `${ORIGIN}${path}`, pathAndQuery: path },
    robots: { state: 'ok', file: parseRobots(text) },
  });
}

/** robots.txt lines that block each of `tokens` from the whole site. */
function blocking(...tokens: string[]): string {
  return tokens.map((t) => `User-agent: ${t}\nDisallow: /\n`).join('\n');
}

describe('reach.robots-ai', () => {
  describe('robots.txt unreachable', () => {
    it('fails, because crawlers must then assume everything is disallowed', () => {
      const s = makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          robots: {
            id: 'robots',
            url: `${ORIGIN}/robots.txt`,
            result: okFetch(`${ORIGIN}/robots.txt`, 'Unavailable', {
              status: 503,
            }),
          },
        },
      });
      const out = check.run(s);
      expect(out.status).toBe('fail');
      expect(out.summary).toMatch(/HTTP 503/);
      expect(out.fixIds).toBeUndefined();
      expect(out.details?.every((d) => d.value.startsWith('blocked'))).toBe(
        true,
      );
    });

    it('names a failed fetch of robots.txt', () => {
      const s = makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          robots: {
            id: 'robots',
            url: `${ORIGIN}/robots.txt`,
            result: failFetch('timeout'),
          },
        },
      });
      const out = check.run(s);
      expect(out.status).toBe('fail');
      expect(out.summary).toMatch(/timed out/);
    });

    it('is evaluated before any robots rule, even without a fetch record', () => {
      const s = makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {},
      });
      expect(check.run(s).status).toBe('fail');
    });
  });

  describe('fail', () => {
    it.each(['Googlebot', 'bingbot'])('fails when %s is blocked', (token) => {
      const out = check.run(withRobots(blocking(token)));
      expect(out.status).toBe('fail');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
      expect(out.summary).toContain(token);
    });

    it('fails when every non-core AI search bot is blocked', () => {
      const tokens = NON_CORE_SEARCH.map((b) => b.token);
      const out = check.run(withRobots(blocking(...tokens)));
      expect(out.status).toBe('fail');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
      expect(out.data?.blockedSearch).toEqual(tokens);
    });

    it('fails when the * group disallows everything', () => {
      const out = check.run(withRobots('User-agent: *\nDisallow: /\n'));
      expect(out.status).toBe('fail');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
    });
  });

  describe('warn', () => {
    it('warns when some non-core AI search bots are blocked', () => {
      const out = check.run(withRobots(blocking('PerplexityBot')));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
      expect(out.summary).toContain('PerplexityBot');
      expect(out.data).toEqual({
        blockedSearch: ['PerplexityBot'],
        blockedUser: [],
        blockedTraining: [],
      });
    });

    it('warns when a user-triggered bot that honours robots.txt is blocked', () => {
      const out = check.run(withRobots(blocking('Claude-User')));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
      expect(out.summary).toContain('Claude-User');
      expect(out.data?.blockedUser).toEqual(['Claude-User']);
    });

    it('evaluates the input path', () => {
      const text = 'User-agent: OAI-SearchBot\nDisallow: /products/\n';
      expect(check.run(withRobots(text, '/products/mug?v=2')).status).toBe(
        'warn',
      );
      expect(check.run(withRobots(text, '/')).status).toBe('pass');
    });

    it('matches the store layout of the lumen fixture', () => {
      const out = check.run(
        withRobots(
          [
            'User-agent: *',
            'Disallow: /policies/',
            'Disallow: /cart',
            '',
            blocking('GPTBot', 'ClaudeBot', 'PerplexityBot'),
          ].join('\n'),
          '/products/amber-glow-candle',
        ),
      );
      expect(out.status).toBe('warn');
      expect(out.data).toEqual({
        blockedSearch: ['PerplexityBot'],
        blockedUser: [],
        blockedTraining: ['GPTBot', 'ClaudeBot'],
      });
    });
  });

  describe('pass', () => {
    it('passes without a robots.txt', () => {
      const out = check.run(makeSnapshot({ robots: { state: 'absent' } }));
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(/no robots\.txt/i);
      expect(out.fixIds).toBeUndefined();
    });

    it('passes a permissive robots.txt', () => {
      const out = check.run(
        withRobots('User-agent: *\nDisallow: /cart\nSitemap: /sitemap.xml\n'),
      );
      expect(out.status).toBe('pass');
      expect(out.fixIds).toBeUndefined();
    });

    it('treats blocked training bots and control tokens as your call', () => {
      const out = check.run(
        withRobots(blocking('GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended')),
      );
      expect(out.status).toBe('pass');
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toEqual({
        blockedSearch: [],
        blockedUser: [],
        blockedTraining: ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot'],
      });
      expect(out.summary).toMatch(/training/);
    });

    it('notes, without warning, user-triggered bots that may not honour robots.txt', () => {
      const out = check.run(
        withRobots(blocking('ChatGPT-User', 'Perplexity-User')),
      );
      expect(out.status).toBe('pass');
      expect(out.data?.blockedUser).toEqual([
        'ChatGPT-User',
        'Perplexity-User',
      ]);
      expect(out.details).toContainEqual({
        label: 'ChatGPT-User',
        value: 'blocked (OpenAI)',
        status: 'info',
      });
    });
  });

  describe('details', () => {
    it('has one row per bot, in AI_BOTS order', () => {
      const out = check.run(withRobots(blocking('Googlebot', 'GPTBot')));
      expect(out.details?.map((d) => d.label)).toEqual(
        AI_BOTS.map((b) => b.token),
      );
      expect(out.details).toContainEqual({
        label: 'Googlebot',
        value: 'blocked (Google)',
        status: 'fail',
      });
      expect(out.details).toContainEqual({
        label: 'bingbot',
        value: 'allowed (Microsoft)',
        status: 'pass',
      });
    });

    it('marks training bots and control tokens as info, blocked or not', () => {
      const out = check.run(withRobots(blocking('GPTBot')));
      for (const bot of AI_BOTS) {
        if (bot.class !== 'training' && bot.class !== 'control') continue;
        expect(out.details?.find((d) => d.label === bot.token)?.status).toBe(
          'info',
        );
      }
      expect(out.details?.find((d) => d.label === 'GPTBot')?.value).toBe(
        'blocked (OpenAI)',
      );
    });

    it('marks blocked search and user bots by their effect', () => {
      const out = check.run(
        withRobots(blocking('PerplexityBot', 'Claude-User', 'Google-Agent')),
      );
      const status = (token: string) =>
        out.details?.find((d) => d.label === token)?.status;
      expect(status('PerplexityBot')).toBe('warn');
      expect(status('Claude-User')).toBe('warn');
      expect(status('Google-Agent')).toBe('info');
      expect(status('OAI-SearchBot')).toBe('pass');
    });
  });
});
