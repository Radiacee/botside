import { describe, expect, it } from 'vitest';
import { parseRobots } from '@/lib/parse/robots';
import type { FetchErrorCode, FetchResult } from '@/lib/types';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './reach-content-signals';

function withRobots(text: string) {
  return makeSnapshot({ robots: { state: 'ok', file: parseRobots(text) } });
}

describe('reach.content-signals', () => {
  it('is unknown when robots.txt could not be fetched', () => {
    const out = check.run(
      makeSnapshot({ robots: { state: 'unreachable', file: null } }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  // A snapshot whose robots.txt request ended in `result`.
  function robotsFailed(result: FetchResult) {
    return makeSnapshot({
      robots: { state: 'unreachable', file: null },
      records: {
        ...makeSnapshot().records,
        robots: {
          id: 'robots',
          url: 'https://healthy.example/robots.txt',
          result,
        },
      },
    });
  }

  it.each<[FetchErrorCode, string]>([
    ['dns', 'its domain name could not be found'],
    ['blocked-address', 'its domain points to a private network address'],
    ['tls', 'the secure connection to it failed'],
    ['network', 'the connection to it failed'],
  ])(
    'does not blame robots.txt when the site could not be reached (%s)',
    (code, reason) => {
      expect(check.run(robotsFailed(failFetch(code)))).toEqual({
        status: 'unknown',
        summary: `The site could not be reached (${reason}), so Botside cannot tell whether its robots.txt declares Content Signals.`,
      });
    },
  );

  it('names the robots.txt problem when robots.txt timed out', () => {
    expect(check.run(robotsFailed(failFetch('timeout')))).toEqual({
      status: 'unknown',
      summary:
        "This site's robots.txt could not be fetched because it timed out, so Botside cannot tell whether it declares Content Signals.",
    });
  });

  it('lists the signals declared for every crawler', () => {
    const out = check.run(
      withRobots(
        'User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n',
      ),
    );
    expect(out.status).toBe('info');
    expect(out.fixIds).toBeUndefined();
    expect(out.summary).toMatch(/search results: yes/);
    expect(out.summary).toMatch(/AI answers: yes/);
    expect(out.summary).toMatch(/AI training: no/);
    expect(out.details).toEqual([
      { label: 'Search results (search)', value: 'yes' },
      { label: 'AI answers (ai-input)', value: 'yes' },
      { label: 'AI training (ai-train)', value: 'no' },
    ]);
  });

  it('shows a signal it does not know as written', () => {
    const out = check.run(
      withRobots('User-agent: *\nContent-Signal: ai-agents=maybe\nAllow: /\n'),
    );
    expect(out.status).toBe('info');
    expect(out.summary).toMatch(/ai-agents: maybe/);
    expect(out.details).toEqual([{ label: 'ai-agents', value: 'maybe' }]);
  });

  it('says none are declared and offers the optional fix', () => {
    const out = check.run(withRobots('User-agent: *\nDisallow: /cart\n'));
    expect(out.status).toBe('info');
    expect(out.summary).toMatch(/no Content Signals/);
    expect(out.fixIds).toEqual(['content-signals']);
  });

  it('counts only signals that apply to every crawler', () => {
    const out = check.run(
      withRobots(
        'User-agent: GPTBot\nContent-Signal: ai-train=no\nDisallow: /\n\nUser-agent: *\nAllow: /\n',
      ),
    );
    expect(out.status).toBe('info');
    expect(out.fixIds).toEqual(['content-signals']);
  });

  it('says none are declared when there is no robots.txt', () => {
    const out = check.run(makeSnapshot({ robots: { state: 'absent' } }));
    expect(out.status).toBe('info');
    expect(out.summary).toMatch(/no robots\.txt/);
    expect(out.fixIds).toEqual(['content-signals']);
  });
});
