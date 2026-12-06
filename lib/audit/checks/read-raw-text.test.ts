import { describe, expect, it } from 'vitest';
import { THRESHOLDS } from '@/lib/config';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './read-raw-text';

describe('read.raw-text', () => {
  it('is unknown when the page could not be read', () => {
    const out = check.run(
      makeSnapshot({
        page: { result: failFetch('robots-disallowed'), facts: null },
      }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('fails an empty app shell', () => {
    const out = check.run(
      makeSnapshot({
        page: {
          facts: {
            visibleText: 'Loading',
            wordCount: 1,
            noscriptText: 'You need to enable JavaScript to run this app.',
            appShell: { detected: true, root: '#root' },
          },
        },
      }),
    );
    expect(out.status).toBe('fail');
    expect(out.fixIds).toEqual(['app-shell-ssr']);
    expect(out.summary).toContain('#root');
    expect(out.details).toContainEqual({
      label: 'Message for browsers without JavaScript',
      value: 'You need to enable JavaScript to run this app.',
    });
  });

  it('quotes only the start of a long message for browsers without JavaScript', () => {
    const message = `Please enable JavaScript. ${'Our full catalogue follows. '.repeat(2_000)}`;
    const out = check.run(
      makeSnapshot({
        page: {
          facts: {
            visibleText: '',
            wordCount: 0,
            noscriptText: message,
            appShell: { detected: true, root: '#app' },
          },
        },
      }),
    );
    const value = out.details?.[0].value ?? '';
    expect(value.startsWith('Please enable JavaScript.')).toBe(true);
    expect(value.length).toBeLessThanOrEqual(301);
    expect(value.endsWith('…')).toBe(true);
  });

  it('warns about thin text', () => {
    const out = check.run(
      makeSnapshot({
        page: {
          facts: {
            visibleText: 'Short page',
            wordCount: THRESHOLDS.thinTextWords - 1,
          },
        },
      }),
    );
    expect(out.status).toBe('warn');
    expect(out.summary).toContain(String(THRESHOLDS.thinTextWords - 1));
    expect(out.fixIds).toBeUndefined();
  });

  it('passes with the word count', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('pass');
    expect(out.summary).toMatch(/400 words/);
    expect(out.fixIds).toBeUndefined();
  });

  it('passes at exactly the thin-text threshold', () => {
    const s = makeSnapshot({
      page: { facts: { wordCount: THRESHOLDS.thinTextWords } },
    });
    expect(check.run(s).status).toBe('pass');
  });
});
