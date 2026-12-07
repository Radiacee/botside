import { MockLanguageModelV4 } from 'ai/test';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { createReportCache, memoryStore } from '@/lib/cache/report-cache';
import { createSummaryCache } from '@/lib/cache/summary-cache';
import { CACHE, EXPLAIN, RATE } from '@/lib/config';
import { explainFacts } from '@/lib/explain/facts';
import { fallbackSummary } from '@/lib/explain/fallback';
import { explainPrompt } from '@/lib/explain/prompt';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { BOT_TOKEN } from '@/lib/site';
import type { AuditReport, SafeFetch } from '@/lib/types';
import { makeReport } from '@/test/helpers/report';
import type { Caller } from './admission';
import { runExplain } from './explain';
import { createRuntime, type Runtime } from './runtime';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

const ENV = { BOTSIDE_AI_SUMMARY: '1' };
const SITE_ENV = { BOTSIDE_SITE_URL: 'https://botside.example' };
// The host the test requests come in on.
const REQUEST_HOST = 'botside-preview.example';
// The start of a ten-minute rate window, so a test's requests never cross into the next one.
const START = Date.parse('2026-12-06T10:00:00.000Z');
const ANSWER = 'A plain summary.';
const MODEL_NAME = 'test/model';

function result(text: string): GenerateResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 20, reasoning: undefined },
    },
    warnings: [],
  };
}

/** A mock model (rule A6: never a real one) that answers `A plain summary.`, after `delayMs`. */
function answering(delayMs = 0): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: async () => {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      return result(ANSWER);
    },
  });
}

function throwing(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: () => Promise.reject(new Error('provider exploded')),
  });
}

let nextIp = 1;

function caller(patch: Partial<Caller> = {}): Caller {
  return {
    ip: `198.51.100.${nextIp++}`,
    host: REQUEST_HOST,
    userAgent: 'Mozilla/5.0',
    fetchSite: 'same-origin',
    fetchMode: 'navigate',
    prefetch: false,
    referred: true,
    ...patch,
  };
}

/** `makeReport()` at another URL of the same site. */
function reportAt(path: string, fetchedAt?: string): AuditReport {
  const report = makeReport();
  return {
    ...report,
    url: `https://healthy.example${path}`,
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
  };
}

let runtimes: { runtime: Runtime; fetch: MockInstance<SafeFetch> }[] = [];
let errors: MockInstance<typeof console.error>;

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  // A summary never fetches a site.
  for (const { fetch } of runtimes) expect(fetch).not.toHaveBeenCalled();
  runtimes = [];
  vi.restoreAllMocks();
});

/**
 * A runtime of its own: every store a memory store on one fake clock, its fetch a recording
 * stub. `reports` are put into its report cache.
 */
async function explainRuntime(reports: AuditReport[] = [makeReport()]) {
  const clock = { now: START };
  const now = () => clock.now;
  const fetch = vi.fn<SafeFetch>(() =>
    Promise.reject(new Error('a summary never fetches')),
  );
  const limiter = createRateLimiter(memoryStore({ now }), now);
  const runtime = createRuntime(SITE_ENV, {
    fetch,
    cache: createReportCache(memoryStore({ now })),
    summaries: createSummaryCache(memoryStore({ now })),
    limiter,
    now: () => new Date(clock.now),
  });
  runtimes.push({ runtime, fetch });
  for (const report of reports) await runtime.cache.set(report.url, report);
  const hit = vi.spyOn(limiter, 'hit');
  const peek = vi.spyOn(runtime, 'peek');
  const summaryGet = vi.spyOn(runtime.summaries, 'get');
  const summarySet = vi.spyOn(runtime.summaries, 'set');
  return { runtime, clock, hit, peek, summaryGet, summarySet };
}

function withModel(mock: MockLanguageModelV4) {
  return { model: mock, name: MODEL_NAME };
}

describe('runExplain', () => {
  it('row 1, off: nothing is read and no model is built', async () => {
    for (const env of [{}, { BOTSIDE_AI_SUMMARY: 'true' }]) {
      const { runtime, hit, peek, summaryGet } = await explainRuntime();
      const model = answering();
      const answer = await runExplain(runtime, {
        rawUrl: makeReport().url,
        caller: caller(),
        env,
        model: withModel(model),
      });
      expect(answer).toEqual({ kind: 'off' });
      expect(peek).not.toHaveBeenCalled();
      expect(summaryGet).not.toHaveBeenCalled();
      expect(hit).not.toHaveBeenCalled();
      expect(model.doGenerateCalls).toHaveLength(0);
    }
  });

  it('row 2: refuses what resolveTarget refuses, before the cache, the limit and the model', async () => {
    const report = makeReport();
    const cases: [string, Caller, unknown][] = [
      [
        'http://127.0.0.1/',
        caller(),
        { code: 'blocked-url', reason: expect.any(String) },
      ],
      [
        `https://${REQUEST_HOST}/report?url=x`,
        caller(),
        { code: 'self-scan', reason: 'own-pages' },
      ],
      [
        report.url,
        caller({ userAgent: `Mozilla/5.0 (compatible; ${BOT_TOKEN}/1.0)` }),
        { code: 'self-scan', reason: 'own-bot' },
      ],
    ];
    for (const [rawUrl, who, refusal] of cases) {
      const { runtime, hit, peek } = await explainRuntime([report]);
      const model = answering();
      const answer = await runExplain(runtime, {
        rawUrl,
        caller: who,
        env: ENV,
        model: withModel(model),
      });
      expect(answer, rawUrl).toEqual({ kind: 'refused', refusal });
      expect(peek).not.toHaveBeenCalled();
      expect(hit).not.toHaveBeenCalled();
      expect(model.doGenerateCalls).toHaveLength(0);
    }
  });

  it('row 3: answers no-report with the normalised URL for an address without a report', async () => {
    const { runtime, hit } = await explainRuntime([]);
    const model = answering();
    const answer = await runExplain(runtime, {
      rawUrl: 'HTTPS://Healthy.example',
      caller: caller(),
      env: ENV,
      model: withModel(model),
    });
    expect(answer).toEqual({
      kind: 'no-report',
      url: 'https://healthy.example/',
    });
    expect(hit).not.toHaveBeenCalled();
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('row 7: writes the summary with the model, from the facts alone, and stores it', async () => {
    const report = makeReport();
    const { runtime, hit } = await explainRuntime([report]);
    const model = answering();
    const answer = await runExplain(runtime, {
      rawUrl: report.url,
      caller: caller(),
      env: ENV,
      model: withModel(model),
    });
    const summary = {
      url: report.url,
      fetchedAt: report.fetchedAt,
      text: ANSWER,
      source: 'model',
      model: MODEL_NAME,
    };
    expect(answer).toEqual({ kind: 'summary', report, summary, cache: 'miss' });
    expect(await runtime.summaries.get(report)).toEqual(summary);
    expect(hit).toHaveBeenCalledTimes(1);
    expect(hit).toHaveBeenCalledWith(
      expect.stringMatching(/^explain:198\.51\.100\.\d+$/),
      EXPLAIN.perIpPerWindow,
      RATE.windowMs,
    );
    expect(model.doGenerateCalls).toHaveLength(1);
    const [, user] = model.doGenerateCalls[0].prompt;
    expect(user).toEqual({
      role: 'user',
      content: [{ type: 'text', text: explainPrompt(explainFacts(report)) }],
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it('row 4, a second request for the same report calls no model', async () => {
    const report = makeReport();
    const { runtime, hit } = await explainRuntime([report]);
    const model = answering();
    const who = caller();
    const ask = () =>
      runExplain(runtime, {
        rawUrl: report.url,
        caller: who,
        env: ENV,
        model: withModel(model),
      });
    const first = await ask();
    const second = await ask();
    expect(first).toMatchObject({ kind: 'summary', cache: 'miss' });
    expect(second).toMatchObject({ kind: 'summary', cache: 'hit' });
    if (first.kind !== 'summary' || second.kind !== 'summary') return;
    expect(second.summary).toEqual(first.summary);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('row 6, two requests at once call the model once', async () => {
    const report = makeReport();
    const { runtime, summarySet } = await explainRuntime([report]);
    const model = answering(50);
    const ask = () =>
      runExplain(runtime, {
        rawUrl: report.url,
        caller: caller(),
        env: ENV,
        model: withModel(model),
      });
    const answers = await Promise.all([ask(), ask()]);
    const summaries = answers.map((answer) =>
      answer.kind === 'summary' ? answer.summary : null,
    );
    expect(summaries[0]).not.toBeNull();
    expect(summaries[1]).toEqual(summaries[0]);
    expect(
      answers.map((answer) =>
        answer.kind === 'summary' ? answer.cache : null,
      ),
    ).toEqual(['miss', 'hit']);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(summarySet).toHaveBeenCalledTimes(1);
  });

  it('row 5, the sixth summary from one address is refused', async () => {
    const reports = [1, 2, 3, 4, 5, 6, 7].map((n) => reportAt(`/p${n}`));
    const { runtime } = await explainRuntime(reports);
    const model = answering();
    const who = caller();
    for (const report of reports.slice(0, 5)) {
      const answer = await runExplain(runtime, {
        rawUrl: report.url,
        caller: who,
        env: ENV,
        model: withModel(model),
      });
      expect(answer).toMatchObject({ kind: 'summary', cache: 'miss' });
    }
    expect(model.doGenerateCalls).toHaveLength(5);
    const sixth = await runExplain(runtime, {
      rawUrl: reports[5].url,
      caller: who,
      env: ENV,
      model: withModel(model),
    });
    expect(sixth).toEqual({
      kind: 'rate-limited',
      url: reports[5].url,
      retryAfterSeconds: expect.any(Number),
    });
    if (sixth.kind !== 'rate-limited') return;
    expect(sixth.retryAfterSeconds).toBeGreaterThan(0);
    expect(sixth.retryAfterSeconds).toBeLessThanOrEqual(600);
    expect(model.doGenerateCalls).toHaveLength(5);
    expect(await runtime.summaries.get(reports[5])).toBeNull();

    const other = await runExplain(runtime, {
      rawUrl: reports[6].url,
      caller: caller(),
      env: ENV,
      model: withModel(model),
    });
    expect(other).toMatchObject({ kind: 'summary', cache: 'miss' });
  });

  it('a summary already written answers even an address over its limit', async () => {
    const reports = [1, 2, 3, 4, 5].map((n) => reportAt(`/p${n}`));
    const { runtime } = await explainRuntime(reports);
    const model = answering();
    const who = caller();
    for (const report of reports) {
      await runExplain(runtime, {
        rawUrl: report.url,
        caller: who,
        env: ENV,
        model: withModel(model),
      });
    }
    const again = await runExplain(runtime, {
      rawUrl: reports[0].url,
      caller: who,
      env: ENV,
      model: withModel(model),
    });
    expect(again).toMatchObject({ kind: 'summary', cache: 'hit' });
  });

  it('a re-scan drops the summary', async () => {
    const report = makeReport();
    const { runtime } = await explainRuntime([report]);
    const model = answering();
    const ask = () =>
      runExplain(runtime, {
        rawUrl: report.url,
        caller: caller(),
        env: ENV,
        model: withModel(model),
      });
    expect(await ask()).toMatchObject({ kind: 'summary', cache: 'miss' });
    const rescanned = { ...report, fetchedAt: '2026-12-06T09:00:00.000Z' };
    await runtime.cache.set(rescanned.url, rescanned);
    const answer = await ask();
    expect(answer).toMatchObject({ kind: 'summary', cache: 'miss' });
    if (answer.kind !== 'summary') return;
    expect(answer.summary.fetchedAt).toBe(rescanned.fetchedAt);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('stores the fallback for a short time when the model fails, then asks the model again', async () => {
    const report = makeReport();
    const { runtime, clock } = await explainRuntime([report]);
    const model = throwing();
    const ask = () =>
      runExplain(runtime, {
        rawUrl: report.url,
        caller: caller(),
        env: ENV,
        model: withModel(model),
      });
    const summary = {
      url: report.url,
      fetchedAt: report.fetchedAt,
      text: fallbackSummary(explainFacts(report)),
      source: 'fallback',
      model: null,
    };
    expect(await ask()).toEqual({
      kind: 'summary',
      report,
      summary,
      cache: 'miss',
    });
    expect(errors).toHaveBeenCalledTimes(1);
    expect(await runtime.summaries.get(report)).toEqual(summary);

    clock.now += CACHE.shortTtlSeconds * 1000 - 1000;
    expect(await ask()).toMatchObject({ kind: 'summary', cache: 'hit' });
    expect(model.doGenerateCalls).toHaveLength(1);

    clock.now += 1000;
    expect(await ask()).toMatchObject({ kind: 'summary', cache: 'miss' });
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('without a model, the deterministic text is the summary and is kept for long', async () => {
    const report = makeReport();
    const { runtime, clock } = await explainRuntime([report]);
    const ask = () =>
      runExplain(runtime, {
        rawUrl: report.url,
        caller: caller(),
        env: { ...ENV, BOTSIDE_AI_MODEL: 'none' },
      });
    const answer = await ask();
    expect(answer).toMatchObject({
      kind: 'summary',
      cache: 'miss',
      summary: {
        text: fallbackSummary(explainFacts(report)),
        source: 'fallback',
        model: null,
      },
    });
    expect(errors).not.toHaveBeenCalled();
    clock.now += CACHE.shortTtlSeconds * 1000;
    expect(await ask()).toMatchObject({ kind: 'summary', cache: 'hit' });
  });
});
