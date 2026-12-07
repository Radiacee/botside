import { describe, expect, it } from 'vitest';
import { EXPLAIN } from '@/lib/config';
import { HOSTILE } from '@/test/helpers/fix-context';
import { explainConfig } from './config';

describe('explainConfig', () => {
  it('is off, with the default model, when nothing is set', () => {
    expect(explainConfig({})).toEqual({
      enabled: false,
      model: EXPLAIN.defaultModel,
    });
  });

  it('is on for BOTSIDE_AI_SUMMARY=1 only', () => {
    for (const value of ['true', 'yes', '0', '', ' 1', '1 ']) {
      expect(
        explainConfig({ BOTSIDE_AI_SUMMARY: value }).enabled,
        JSON.stringify(value),
      ).toBe(false);
    }
    expect(explainConfig({ BOTSIDE_AI_SUMMARY: '1' }).enabled).toBe(true);
  });

  it('takes the default model for an unset or empty name', () => {
    expect(explainConfig({ BOTSIDE_AI_MODEL: undefined }).model).toBe(
      EXPLAIN.defaultModel,
    );
    expect(explainConfig({ BOTSIDE_AI_MODEL: '' }).model).toBe(
      EXPLAIN.defaultModel,
    );
  });

  it('holds no model for none', () => {
    expect(explainConfig({ BOTSIDE_AI_MODEL: 'none' }).model).toBeNull();
  });

  it.each(['anthropic/claude-haiku-5.5', 'Example/Model_1:beta'])(
    'takes the model %s as it is',
    (name) => {
      expect(explainConfig({ BOTSIDE_AI_MODEL: name }).model).toBe(name);
    },
  );

  it.each([
    'claude',
    'a/b/c',
    'https://x.example/y',
    'a b/c',
    `a/${'b'.repeat(128)}`,
    HOSTILE,
  ])('holds no model for a name that does not parse: %s', (name) => {
    expect(explainConfig({ BOTSIDE_AI_MODEL: name }).model).toBeNull();
  });

  it('accepts its own default model', () => {
    expect(
      explainConfig({ BOTSIDE_AI_MODEL: EXPLAIN.defaultModel }).model,
    ).toBe(EXPLAIN.defaultModel);
  });

  it('reads process.env when given nothing', () => {
    expect(explainConfig()).toEqual(explainConfig(process.env));
  });
});
