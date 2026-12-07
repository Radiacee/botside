import { EXPLAIN } from '../config';

/** Whether the summary is on, and the model that writes it. */
export interface ExplainConfig {
  enabled: boolean;
  model: string | null; // null: write the summary without a model
}

// A model of the AI Gateway, `creator/model`: a creator of up to 40 letters, digits and
// hyphens, and a model name of up to 80 that may also hold `.`, `_` and `:`.
const MODEL_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][\w.:-]{0,79}$/i;

/**
 * The summary's configuration, read when a request arrives; the only reader of the two
 * variables (rule A5). `BOTSIDE_AI_SUMMARY=1` turns it on, and any other value leaves it off.
 * `BOTSIDE_AI_MODEL` unset or empty means the default model, `none` means no model, and a
 * name that does not parse also means no model, so that a typing error cannot spend money.
 */
export function explainConfig(
  env: Record<string, string | undefined> = process.env,
): ExplainConfig {
  return {
    enabled: env.BOTSIDE_AI_SUMMARY === '1',
    model: modelOf(env.BOTSIDE_AI_MODEL),
  };
}

function modelOf(name: string | undefined): string | null {
  if (name === undefined || name === '') return EXPLAIN.defaultModel;
  return MODEL_PATTERN.test(name) ? name : null;
}
