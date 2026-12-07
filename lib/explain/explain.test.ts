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
import { EXPLAIN } from '@/lib/config';
import { HOSTILE } from '@/test/helpers/fix-context';
import { FACTS } from '@/test/helpers/explain-facts';
import { acceptSummary, explain } from './explain';
import { fallbackSummary } from './fallback';
import { EXPLAIN_INSTRUCTIONS, explainPrompt } from './prompt';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type FinishReason = GenerateResult['finishReason']['unified'];

/** A mock model that answers `text` with the finish reason `unified` (rule A6: never a real model). */
function answering(
  text: string,
  unified: FinishReason = 'stop',
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: () =>
      Promise.resolve({
        content: [{ type: 'text', text }],
        finishReason: { unified, raw: undefined },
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
      }),
  });
}

const FALLBACK = {
  text: fallbackSummary(FACTS),
  source: 'fallback',
  model: null,
} as const;

let errors: MockInstance<typeof console.error>;

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The one line logged, parsed; fails unless exactly one was logged. */
function loggedLine(): Record<string, unknown> {
  expect(errors).toHaveBeenCalledTimes(1);
  const [line] = errors.mock.calls[0] as unknown[];
  expect(typeof line).toBe('string');
  return JSON.parse(line as string) as Record<string, unknown>;
}

describe('acceptSummary', () => {
  it('collapses white space', () => {
    expect(acceptSummary('  Two\n\nlines.  ')).toBe('Two lines.');
  });

  it('refuses an empty text', () => {
    expect(acceptSummary('')).toBeNull();
    expect(acceptSummary('   ')).toBeNull();
  });

  it(`keeps at most ${EXPLAIN.maxChars} characters`, () => {
    expect(acceptSummary('a'.repeat(EXPLAIN.maxChars))).toBe(
      'a'.repeat(EXPLAIN.maxChars),
    );
    expect(acceptSummary('a'.repeat(EXPLAIN.maxChars + 1))).toBeNull();
  });

  it.each(['guarantee', 'Boost', 'more traffic'])(
    'refuses a text that holds %s',
    (word) => {
      expect(acceptSummary(`This page will ${word} things.`)).toBeNull();
    },
  );

  it('keeps markup as text, since it is shown as text', () => {
    expect(acceptSummary(HOSTILE)).toBe(HOSTILE);
  });
});

describe('explain', () => {
  it('uses an answer that stops and is accepted', async () => {
    const model = answering('This page is readable.');
    expect(await explain(FACTS, { model, name: 'test/model' })).toEqual({
      text: 'This page is readable.',
      source: 'model',
      model: 'test/model',
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    const [call] = model.doGenerateCalls;
    expect(call.prompt[0]).toEqual({
      role: 'system',
      content: EXPLAIN_INSTRUCTIONS,
    });
    expect(call.prompt[1]).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: explainPrompt(FACTS) }],
    });
    expect(call.prompt).toHaveLength(2);
    expect(call.maxOutputTokens).toBe(EXPLAIN.maxOutputTokens);
    expect(call.reasoning).toBe('low');
    expect(call.temperature).toBeUndefined();
    expect(call.topP).toBeUndefined();
    expect(call.topK).toBeUndefined();
    expect(errors).not.toHaveBeenCalled();
  });

  it('writes the fallback without a model, and logs nothing', async () => {
    expect(await explain(FACTS, null)).toEqual(FALLBACK);
    expect(errors).not.toHaveBeenCalled();
  });

  describe('falls back, and logs one line without the answer, for every failure', () => {
    it.each(['length', 'content-filter', 'error', 'other'] as const)(
      'the finish reason %s',
      async (reason) => {
        const model = answering('SECRET-ANSWER', reason);
        expect(await explain(FACTS, { model, name: 'test/model' })).toEqual(
          FALLBACK,
        );
        const line = loggedLine();
        expect(line).toMatchObject({
          event: 'explain-failed',
          model: 'test/model',
        });
        expect(String(line.message)).toContain(reason);
        expect(JSON.stringify(line)).not.toContain('SECRET-ANSWER');
      },
    );

    it.each([
      ['an empty answer', ''],
      ['an answer that is too long', 'SECRET-ANSWER '.repeat(100)],
      ['an answer with a banned word', 'SECRET-ANSWER: a guarantee.'],
    ])('%s', async (_, text) => {
      const model = answering(text);
      expect(await explain(FACTS, { model, name: 'test/model' })).toEqual(
        FALLBACK,
      );
      const line = loggedLine();
      expect(line.event).toBe('explain-failed');
      expect(JSON.stringify(line)).not.toContain('SECRET-ANSWER');
    });

    it('a model that throws', async () => {
      const model = new MockLanguageModelV4({
        doGenerate: () => Promise.reject(new Error('provider exploded')),
      });
      expect(await explain(FACTS, { model, name: 'test/model' })).toEqual(
        FALLBACK,
      );
      expect(loggedLine()).toMatchObject({
        event: 'explain-failed',
        model: 'test/model',
        message: 'provider exploded',
      });
      expect(model.doGenerateCalls).toHaveLength(1);
    });

    it('a model that never answers, past the timeout', async () => {
      const model = new MockLanguageModelV4({
        doGenerate: ({ abortSignal }) =>
          new Promise((_, reject) => {
            abortSignal?.addEventListener('abort', () =>
              reject(abortSignal.reason as Error),
            );
          }),
      });
      const started = performance.now();
      expect(
        await explain(FACTS, { model, name: 'test/model' }, { timeoutMs: 50 }),
      ).toEqual(FALLBACK);
      expect(performance.now() - started).toBeLessThan(1_000);
      expect(loggedLine().event).toBe('explain-failed');
    });

    it('a model of the gateway without a key, under the loopback-only fetch', async () => {
      // No key and no OIDC token, so the gateway fails on authentication whatever the
      // developer's environment holds. Hermeticity does not rest on this: the loopback-only
      // fetch of test/helpers/hermetic-fetch.ts refuses any real host either way.
      vi.stubEnv('AI_GATEWAY_API_KEY', '');
      vi.stubEnv('VERCEL_OIDC_TOKEN', '');
      const name = 'anthropic/claude-opus-5.5';
      expect(await explain(FACTS, { model: name, name })).toEqual(FALLBACK);
      expect(loggedLine()).toMatchObject({
        event: 'explain-failed',
        model: name,
      });
    });
  });
});
