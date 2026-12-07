import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReportCache, memoryStore } from '@/lib/cache/report-cache';
import { createSummaryCache } from '@/lib/cache/summary-cache';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { SUMMARY_NOTICES } from '@/lib/report/labels';
import type { SafeFetch } from '@/lib/types';
import { makeReport } from '@/test/helpers/report';
import { createRuntime } from './runtime';
import { summaryViewFor } from './summary-view';

const ON = { BOTSIDE_AI_SUMMARY: '1' };

afterEach(() => vi.restoreAllMocks());

/** A runtime of its own, its stores in memory; nothing in it may fetch or count. */
function viewRuntime() {
  const fetch = vi.fn<SafeFetch>(() =>
    Promise.reject(new Error('a view never fetches')),
  );
  const limiter = createRateLimiter(memoryStore());
  const runtime = createRuntime(
    {},
    {
      fetch,
      cache: createReportCache(memoryStore()),
      summaries: createSummaryCache(memoryStore()),
      limiter,
    },
  );
  const hit = vi.spyOn(limiter, 'hit');
  return { runtime, fetch, hit };
}

describe('summaryViewFor', () => {
  it('is none when the summary is off, whatever is cached', async () => {
    const { runtime, hit } = viewRuntime();
    const report = makeReport();
    await runtime.summaries.set({
      url: report.url,
      fetchedAt: report.fetchedAt,
      text: 'Cached.',
      source: 'fallback',
      model: null,
    });
    for (const env of [{}, { BOTSIDE_AI_SUMMARY: 'true' }]) {
      expect(
        await summaryViewFor(runtime, {
          report,
          platform: null,
          notice: 'rate-limited',
          env,
        }),
      ).toEqual({ kind: 'none' });
    }
    expect(hit).not.toHaveBeenCalled();
  });

  it('shows a summary of this report, over a notice', async () => {
    const { runtime, hit, fetch } = viewRuntime();
    const report = makeReport();
    await runtime.summaries.set({
      url: report.url,
      fetchedAt: report.fetchedAt,
      text: 'A plain summary.',
      source: 'model',
      model: 'test/model',
    });
    expect(
      await summaryViewFor(runtime, {
        report,
        platform: 'shopify',
        notice: 'rate-limited',
        env: ON,
      }),
    ).toEqual({
      kind: 'summary',
      text: 'A plain summary.',
      source: 'model',
      model: 'test/model',
    });
    expect(hit).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignores a summary of an earlier scan of the address', async () => {
    const { runtime } = viewRuntime();
    const report = makeReport();
    await runtime.summaries.set({
      url: report.url,
      fetchedAt: '2026-12-01T00:00:00.000Z',
      text: 'Old.',
      source: 'fallback',
      model: null,
    });
    expect(
      await summaryViewFor(runtime, {
        report,
        platform: null,
        notice: null,
        env: ON,
      }),
    ).toMatchObject({ kind: 'offer' });
  });

  it('shows the notice with the offer', async () => {
    const { runtime, hit } = viewRuntime();
    const report = makeReport();
    for (const notice of ['rate-limited', 'no-report'] as const) {
      expect(
        await summaryViewFor(runtime, {
          report,
          platform: 'webflow',
          notice,
          env: ON,
        }),
      ).toEqual({
        kind: 'refused',
        message: SUMMARY_NOTICES[notice],
        url: report.url,
        platform: 'webflow',
        usesModel: true,
      });
    }
    expect(hit).not.toHaveBeenCalled();
  });

  it('offers a summary, saying whether a model writes it', async () => {
    const { runtime, hit } = viewRuntime();
    const report = makeReport();
    expect(
      await summaryViewFor(runtime, {
        report,
        platform: null,
        notice: null,
        env: ON,
      }),
    ).toEqual({
      kind: 'offer',
      url: report.url,
      platform: null,
      usesModel: true,
    });
    expect(
      await summaryViewFor(runtime, {
        report,
        platform: 'shopify',
        notice: null,
        env: { ...ON, BOTSIDE_AI_MODEL: 'none' },
      }),
    ).toEqual({
      kind: 'offer',
      url: report.url,
      platform: 'shopify',
      usesModel: false,
    });
    expect(hit).not.toHaveBeenCalled();
  });

  it('reads a cache that fails as no summary', async () => {
    const { runtime, hit } = viewRuntime();
    vi.spyOn(runtime.summaries, 'get').mockRejectedValue(
      new Error('store down'),
    );
    const report = makeReport();
    expect(
      await summaryViewFor(runtime, {
        report,
        platform: null,
        notice: null,
        env: ON,
      }),
    ).toEqual({
      kind: 'offer',
      url: report.url,
      platform: null,
      usesModel: true,
    });
    expect(hit).not.toHaveBeenCalled();
  });
});
