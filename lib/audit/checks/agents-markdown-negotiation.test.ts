import { describe, expect, it } from 'vitest';
import type { FetchResult, Snapshot } from '@/lib/types';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './agents-markdown-negotiation';

const UNSUPPORTED =
  'This page does not return a Markdown version when an AI agent asks for one, which is normal: a Markdown version is an optional extra.';

describe('agents.markdown-negotiation', () => {
  it('is unknown when the probe got no usable answer', () => {
    const s = makeSnapshot({
      markdown: { state: 'unknown', contentType: null },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'Botside could not tell whether this page has a Markdown version, because the request for one did not get a usable answer.',
    });
  });

  it('says that no Markdown version was asked for when the probe was skipped', () => {
    const records = { ...makeSnapshot().records };
    delete records.markdown;
    const s = makeSnapshot({
      records,
      markdown: { state: 'unknown', contentType: null },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'Botside did not ask for a Markdown version of this page, so it could not tell whether there is one.',
    });
  });

  describe('a probe that was never sent', () => {
    const PAGE_URL = 'https://healthy.example/';
    function withMarkdown(result: FetchResult): Snapshot {
      const records = {
        ...makeSnapshot().records,
        markdown: { id: 'markdown' as const, url: PAGE_URL, result },
      };
      return makeSnapshot({
        records,
        markdown: { state: 'unknown', contentType: null },
      });
    }

    it.each<[string, FetchResult, string]>([
      [
        'a call the budget refused',
        { ok: false, code: 'budget-exceeded', ms: 0 },
        ', because the scan reached its time or request limit first',
      ],
      [
        'a URL robots.txt disallows',
        { ok: false, code: 'robots-disallowed', url: PAGE_URL, ms: 0 },
        ", because this site's robots.txt does not allow BotsideBot there",
      ],
    ])('says Botside did not ask, and why (%s)', (_, result, why) => {
      expect(check.run(withMarkdown(result))).toEqual({
        status: 'unknown',
        summary: `Botside did not ask for a Markdown version of this page${why}, so it could not tell whether there is one.`,
      });
    });

    it('says why when robots.txt could not be fetched', () => {
      const s = withMarkdown({
        ok: false,
        code: 'robots-disallowed',
        url: PAGE_URL,
        ms: 0,
      });
      s.robots = { state: 'unreachable', file: null };
      s.records.robots = {
        id: 'robots',
        url: 'https://healthy.example/robots.txt',
        result: failFetch('timeout'),
      };
      expect(check.run(s).summary).toBe(
        'Botside did not ask for a Markdown version of this page, because robots.txt could not be fetched, so it could not tell whether there is one.',
      );
    });

    it('keeps the usable-answer sentence for a request that timed out', () => {
      expect(check.run(withMarkdown(failFetch('timeout'))).summary).toBe(
        'Botside could not tell whether this page has a Markdown version, because the request for one did not get a usable answer.',
      );
    });
  });

  it('is info when the page answers with Markdown', () => {
    const s = makeSnapshot({
      markdown: {
        state: 'supported',
        contentType: 'text/markdown; charset=utf-8',
      },
    });
    expect(check.run(s)).toEqual({
      status: 'info',
      summary:
        'This page returns a Markdown version to AI agents that ask for one.',
      details: [
        {
          label: 'Content type returned',
          value: 'text/markdown; charset=utf-8',
        },
      ],
    });
  });

  it('is info, and says this is normal, when the page answers with HTML', () => {
    expect(check.run(makeSnapshot())).toEqual({
      status: 'info',
      summary: UNSUPPORTED,
      details: [
        { label: 'Content type returned', value: 'text/html; charset=utf-8' },
      ],
    });
  });

  it('does not claim HTML when the answer is of another type', () => {
    const s = makeSnapshot({
      markdown: { state: 'unsupported', contentType: 'text/plain' },
    });
    expect(check.run(s)).toEqual({
      status: 'info',
      summary: UNSUPPORTED,
      details: [{ label: 'Content type returned', value: 'text/plain' }],
    });
  });

  it('leaves out the content type when there is none', () => {
    const s = makeSnapshot({
      markdown: { state: 'unsupported', contentType: null },
    });
    expect(check.run(s)).toEqual({ status: 'info', summary: UNSUPPORTED });
  });

  it('bounds a long content type', () => {
    const s = makeSnapshot({
      markdown: {
        state: 'unsupported',
        contentType: `text/html; ${'x'.repeat(500)}`,
      },
    });
    expect(check.run(s).details?.[0].value.length).toBeLessThanOrEqual(80);
  });
});
