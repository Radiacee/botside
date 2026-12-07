import { generateText, type LanguageModel } from 'ai';
import { EXPLAIN } from '../config';
import { BANNED_WORDS } from '../data/banned-words';
import { logFailure } from '../log';
import type { SummarySource } from '../report/view-types';
import { fallbackSummary } from './fallback';
import type { ExplainFacts } from './facts';
import { EXPLAIN_INSTRUCTIONS, explainPrompt } from './prompt';

/** The model that writes the summary: a `creator/model` string of the AI Gateway, or a test's mock model. */
export interface ExplainModel {
  model: LanguageModel;
  name: string;
}

/** A summary, and who wrote it. */
export interface Explanation {
  text: string;
  source: SummarySource;
  model: string | null;
}

/** The text as it may be shown (white space collapsed), or null when it may not be. */
export function acceptSummary(text: string): string | null {
  const verdict = judged(text);
  return verdict.ok ? verdict.text : null;
}

// Why an answer may not be shown, in words that never quote it.
function judged(
  text: string,
): { ok: true; text: string } | { ok: false; why: string } {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed === '') return { ok: false, why: 'the answer is empty' };
  if (collapsed.length > EXPLAIN.maxChars) {
    return {
      ok: false,
      why: `the answer is longer than ${EXPLAIN.maxChars} characters`,
    };
  }
  const lower = collapsed.toLowerCase();
  if (BANNED_WORDS.some((word) => lower.includes(word))) {
    return { ok: false, why: 'the answer holds a banned word' };
  }
  return { ok: true, text: collapsed };
}

/**
 * The summary of the facts: the model's answer when there is a model, it finished with the
 * finish reason `stop` and `acceptSummary` keeps it; otherwise `fallbackSummary(facts)`, with
 * one `explain-failed` line logged when a model was asked. One call, not streamed (a
 * fallback cannot replace half a stream), with no sampling setting, low reasoning and a
 * timeout. Never rejects.
 */
export async function explain(
  facts: ExplainFacts,
  model: ExplainModel | null,
  options: { timeoutMs?: number } = {},
): Promise<Explanation> {
  const fallback: Explanation = {
    text: fallbackSummary(facts),
    source: 'fallback',
    model: null,
  };
  if (model === null) return fallback;
  try {
    const { text, finishReason } = await generateText({
      model: model.model,
      instructions: EXPLAIN_INSTRUCTIONS,
      prompt: explainPrompt(facts),
      maxOutputTokens: EXPLAIN.maxOutputTokens,
      reasoning: 'low',
      maxRetries: 1,
      timeout: options.timeoutMs ?? EXPLAIN.timeoutMs,
    });
    if (finishReason !== 'stop') {
      return refused(
        fallback,
        model,
        `the answer ended with the finish reason ${finishReason}`,
      );
    }
    const verdict = judged(text);
    if (!verdict.ok) return refused(fallback, model, verdict.why);
    return { text: verdict.text, source: 'model', model: model.name };
  } catch (error) {
    logFailure('explain-failed', error, { model: model.name });
    return fallback;
  }
}

function refused(
  fallback: Explanation,
  model: ExplainModel,
  why: string,
): Explanation {
  logFailure('explain-failed', new Error(why), { model: model.name });
  return fallback;
}
