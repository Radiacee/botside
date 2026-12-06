import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeError, errorText, logFailure } from './log';

afterEach(() => vi.restoreAllMocks());

describe('describeError', () => {
  it("keeps an error's name and message", () => {
    expect(describeError(new TypeError('x is not a function'))).toEqual({
      name: 'TypeError',
      message: 'x is not a function',
    });
  });

  it('leaves out the query and fragment of every URL', () => {
    const { message } = describeError(
      new Error(
        'GET https://shop.example/p/1?token=abc&email=a@b.example#top and http://x.example/?q=1 failed',
      ),
    );
    expect(message).toBe(
      'GET https://shop.example/p/1 and http://x.example/ failed',
    );
  });

  it('leaves out double-quoted excerpts, where V8 quotes text it could not parse', () => {
    const { message } = describeError(
      new SyntaxError(
        `Unexpected token '<', "<!doctype html><title>Secret page" is not valid JSON`,
      ),
    );
    expect(message).toBe(`Unexpected token '<', "…" is not valid JSON`);
  });

  it('keeps the message on one line and clips it to 200 characters', () => {
    const { message } = describeError(
      new Error(`first line\nsecond line ${'z'.repeat(500)}`),
    );
    expect(message.startsWith('first line second line zzz')).toBe(true);
    expect(message).toHaveLength(200);
    expect(message.endsWith('…')).toBe(true);
  });

  it('names a thrown value that is not an Error by its type, without the value', () => {
    expect(describeError('page text')).toEqual({
      name: 'a thrown string',
      message: '',
    });
    expect(describeError(undefined)).toEqual({
      name: 'a thrown undefined',
      message: '',
    });
  });
});

describe('errorText', () => {
  it('is the name and the message, or the name alone', () => {
    expect(errorText(new RangeError('too far'))).toBe('RangeError: too far');
    expect(errorText(42)).toBe('a thrown number');
  });
});

describe('logFailure', () => {
  it('logs one JSON line with the event, the fields, the name and the message', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const text = logFailure('check-failed', new Error('broken\ncheck'), {
      check: 'reach.sitemap',
    });

    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as [string];
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({
      event: 'check-failed',
      check: 'reach.sitemap',
      error: 'Error',
      message: 'broken check',
    });
    expect(text).toBe('Error: broken check');
  });
});
