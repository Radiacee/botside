import { describe, expect, it } from 'vitest';
import { AI_BOTS } from '@/lib/data/ai-bots';
import { parseRobots } from '@/lib/parse/robots';
import type { FetchErrorCode, FetchFail } from '@/lib/types';
import {
  failFetch,
  makeSnapshot,
  okFetch,
  robotsChallengedSnapshot,
} from '@/test/helpers/snapshot';
import { check } from './reach-robots-ai';

const ORIGIN = 'https://healthy.example';
const NON_CORE_SEARCH = AI_BOTS.filter((b) => b.class === 'search' && !b.core);

/** A snapshot whose robots.txt is `text`, audited at `path`, which answered without a redirect. */
function withRobots(text: string, path = '/') {
  return makeSnapshot({
    input: { url: `${ORIGIN}${path}`, pathAndQuery: path },
    robots: { state: 'ok', file: parseRobots(text) },
    page: { url: `${ORIGIN}${path}`, result: { finalUrl: `${ORIGIN}${path}` } },
  });
}

/** A snapshot whose robots.txt is `text`, audited at `/`, which redirected to `finalUrl`. */
function redirected(text: string, finalUrl: string) {
  return makeSnapshot({
    input: { url: `${ORIGIN}/`, pathAndQuery: '/' },
    robots: { state: 'ok', file: parseRobots(text) },
    page: {
      url: `${ORIGIN}/`,
      result: okFetch(finalUrl, '<!doctype html>', { redirects: [finalUrl] }),
    },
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

    it.each<[FetchErrorCode, string]>([
      ['dns', 'its domain name could not be found'],
      ['blocked-address', 'its domain points to a private network address'],
      ['tls', 'the secure connection to it failed'],
      ['network', 'the connection to it failed'],
    ])(
      'is unknown when the site itself could not be reached (%s)',
      (code, reason) => {
        const s = makeSnapshot({
          robots: { state: 'unreachable', file: null },
          records: {
            robots: {
              id: 'robots',
              url: `${ORIGIN}/robots.txt`,
              result: failFetch(code),
            },
          },
        });
        const out = check.run(s);
        expect(out.status).toBe('unknown');
        expect(out.summary).toBe(
          `The site could not be reached (${reason}), so Botside cannot tell which AI crawlers its robots.txt lets in.`,
        );
        expect(out.fixIds).toBeUndefined();
        expect(out.data).toBeUndefined();
      },
    );

    it('is unknown, not a fail, when a bot challenge answered for robots.txt, and names the service', () => {
      const out = check.run(robotsChallengedSnapshot());
      expect(out.status).toBe('unknown');
      expect(out.summary).toBe(
        "Vercel answered Botside's request for this site's robots.txt with a bot challenge, so Botside could not read the file and cannot tell which AI crawlers it lets in.",
      );
      expect(out.details).toEqual([
        {
          label: 'Challenge signal',
          value: 'header x-vercel-mitigated: challenge',
        },
        { label: 'HTTP status', value: '429' },
      ]);
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toBeUndefined();
    });

    it('still fails on a bare 429, which names no challenge service', () => {
      const s = makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          robots: {
            id: 'robots',
            url: `${ORIGIN}/robots.txt`,
            result: okFetch(`${ORIGIN}/robots.txt`, 'Too many requests', {
              status: 429,
              headers: { 'content-type': 'text/plain' },
            }),
          },
        },
      });
      const out = check.run(s);
      expect(out.status).toBe('fail');
      expect(out.summary).toMatch(/HTTP 429/);
    });

    it.each<FetchErrorCode>(['budget-exceeded', 'self-scan', 'blocked-url'])(
      "is unknown when Botside's own limits kept robots.txt out of reach (%s)",
      (code) => {
        const s = makeSnapshot({
          robots: { state: 'unreachable', file: null },
          records: {
            robots: {
              id: 'robots',
              url: `${ORIGIN}/robots.txt`,
              result: failFetch(code),
            },
          },
        });
        const out = check.run(s);
        expect(out.status).toBe('unknown');
        expect(out.fixIds).toBeUndefined();
        expect(out.data).toBeUndefined();
      },
    );
  });

  describe('a page that robots.txt kept Botside from', () => {
    function disallowed(url?: string): FetchFail {
      return url === undefined
        ? { ok: false, code: 'robots-disallowed', ms: 0 }
        : { ok: false, code: 'robots-disallowed', url, ms: 0 };
    }

    it('also checks the redirect hop that robots.txt disallowed', () => {
      // /go redirects into /blocked/page, which every crawler is kept from.
      const s = makeSnapshot({
        input: { url: `${ORIGIN}/go`, pathAndQuery: '/go' },
        robots: {
          state: 'ok',
          file: parseRobots('User-agent: *\nDisallow: /blocked/\n'),
        },
        page: {
          url: `${ORIGIN}/go`,
          result: disallowed(`${ORIGIN}/blocked/page`),
          html: null,
          facts: null,
          structured: null,
        },
      });
      const out = check.run(s);
      expect(out.status).toBe('fail');
      expect(out.details).toContainEqual({
        label: 'Googlebot',
        value: 'blocked at /blocked/page (Google)',
        status: 'fail',
      });
    });

    it('checks the page itself when robots.txt disallowed it', () => {
      const s = makeSnapshot({
        robots: {
          state: 'ok',
          file: parseRobots('User-agent: *\nDisallow: /\n'),
        },
        page: { result: disallowed(`${ORIGIN}/`), html: null, facts: null },
      });
      const out = check.run(s);
      expect(out.status).toBe('fail');
      expect(out.details).toContainEqual({
        label: 'Googlebot',
        value: 'blocked (Google)',
        status: 'fail',
      });
    });

    it('is unknown, not a pass, when the result does not name the disallowed URL', () => {
      const s = makeSnapshot({
        robots: {
          state: 'ok',
          file: parseRobots('User-agent: GPTBot\nDisallow: /\n'),
        },
        page: { result: disallowed(), html: null, facts: null },
      });
      const out = check.run(s);
      expect(out.status).toBe('unknown');
      expect(out.summary).toBe(
        "Botside cannot tell which AI crawlers may read this page: this site's robots.txt kept it from reaching the page and from seeing which page the site sends crawlers to.",
      );
      expect(out.fixIds).toBeUndefined();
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

  describe('redirects', () => {
    const GPTBOT_EN_US = 'User-agent: GPTBot\nDisallow: /en-us/\n';

    it('also checks the path that a locale redirect on the same host leads to', () => {
      const out = check.run(redirected(GPTBOT_EN_US, `${ORIGIN}/en-us/`));
      expect(out.data?.blockedTraining).toEqual(['GPTBot']);
      expect(out.details).toContainEqual({
        label: 'GPTBot',
        value: 'blocked at /en-us/ (OpenAI)',
        status: 'info',
      });
      expect(out.details).toHaveLength(AI_BOTS.length);
    });

    it('warns when only the redirect target blocks an AI search bot', () => {
      const out = check.run(
        redirected(
          'User-agent: PerplexityBot\nDisallow: /en-us/\n',
          `${ORIGIN}/en-us/`,
        ),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['robots-ai-rules']);
      expect(out.data?.blockedSearch).toEqual(['PerplexityBot']);
    });

    it('checks a query that only the final URL has', () => {
      const text = 'User-agent: OAI-SearchBot\nDisallow: /*?currency=\n';
      const out = check.run(redirected(text, `${ORIGIN}/?currency=EUR`));
      expect(out.status).toBe('warn');
      expect(out.data?.blockedSearch).toEqual(['OAI-SearchBot']);
    });

    it('leaves the result unchanged when the final path is allowed', () => {
      const text = 'User-agent: GPTBot\nDisallow: /private/\n';
      expect(check.run(redirected(text, `${ORIGIN}/en-us/`))).toEqual(
        check.run(withRobots(text)),
      );
    });

    it('checks only the audited path after a redirect to another host, and says so', () => {
      const out = check.run(
        redirected(GPTBOT_EN_US, 'https://www.healthy.example/en-us/'),
      );
      expect(out.status).toBe('pass');
      expect(out.data?.blockedTraining).toEqual([]);
      expect(out.details?.slice(0, AI_BOTS.length).map((d) => d.label)).toEqual(
        AI_BOTS.map((b) => b.token),
      );
      const note = out.details?.[AI_BOTS.length];
      expect(note).toMatchObject({ label: 'Final host', status: 'info' });
      expect(note?.value).toMatch(/www\.healthy\.example.*not checked/);
      expect(out.details).toHaveLength(AI_BOTS.length + 1);
    });

    it('judges by origin, so a final URL on plain HTTP is not checked', () => {
      const out = check.run(
        redirected(GPTBOT_EN_US, 'http://healthy.example/en-us/'),
      );
      expect(out.data?.blockedTraining).toEqual([]);
      expect(out.details?.[AI_BOTS.length]).toMatchObject({
        label: 'Final host',
        status: 'info',
      });
    });

    it('checks the final path on the host that robots.txt itself redirected to', () => {
      // The audited host sends crawlers to www, robots.txt included, so its rules are www's.
      const www = 'https://www.healthy.example';
      const s = redirected(GPTBOT_EN_US, `${www}/en-us/`);
      s.records.robots = {
        id: 'robots',
        url: `${ORIGIN}/robots.txt`,
        result: okFetch(`${www}/robots.txt`, GPTBOT_EN_US, {
          headers: { 'content-type': 'text/plain' },
          redirects: [`${www}/robots.txt`],
        }),
      };
      const out = check.run(s);
      expect(out.data?.blockedTraining).toEqual(['GPTBot']);
      expect(out.details).toHaveLength(AI_BOTS.length);
    });
  });
});
