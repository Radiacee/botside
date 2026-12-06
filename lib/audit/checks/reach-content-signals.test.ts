import { describe, expect, it } from 'vitest';
import { parseRobots } from '@/lib/parse/robots';
import { makeSnapshot } from '@/test/helpers/snapshot';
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
