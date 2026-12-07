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
    expect(message).toBe(`Unexpected token '…', "…" is not valid JSON`);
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

// The scrub's vectors: a message in, the message describeError logs.
const SCRUB_VECTORS: [string, string][] = [
  [
    '\u001b[1m\u001b[31mUnauthenticated request to AI Gateway.\u001b[0m\n\nTo authenticate, set X',
    'Unauthenticated request to AI Gateway. To authenticate, set X',
  ],
  ['a\u0000b\u0007c\u009bd', 'a b c d'],
  [
    `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`,
    `Unexpected token '…', "…"... is not valid JSON`,
  ],
  [
    `Unexpected token 'S', "{"a": Secret page text}" is not valid JSON`,
    `Unexpected token '…', "…" is not valid JSON`,
  ],
  ['bad value "abc" then "unterminated secret', 'bad value "…"'],
  [
    `Unexpected identifier 'SecretPageText' in template`,
    `Unexpected identifier '…' in template`,
  ],
  [
    `Cannot read properties of undefined (reading 'title')`,
    `Cannot read properties of undefined (reading 'title')`,
  ],
  [
    'Invalid value `Secret page text` for header',
    'Invalid value `…` for header',
  ],
  ['connect ECONNREFUSED 203.0.113.9:443', 'connect ECONNREFUSED <ip>:443'],
  ['store failed for ip:198.51.100.7', 'store failed for ip:<ip>'],
  [
    'connect ECONNREFUSED [2001:db8::2]:8443, then ::1 and 2001:db8:0:0:0:0:0:1',
    'connect ECONNREFUSED <ip>:8443, then <ip> and <ip>',
  ],
  [
    'fetch https://user:pass@shop.example/path?token=abc#frag failed',
    'fetch https://shop.example/path failed',
  ],
  [
    'connect ECONNREFUSED 2001:db8:1:2:3:4:5:6:443',
    'connect ECONNREFUSED <ip>',
  ],
  ['connect ETIMEDOUT 2606:4700:10:0:0:0:6814:1:443', 'connect ETIMEDOUT <ip>'],
  [
    'fetch https://user:p@ss@shop.example/ failed',
    'fetch https://shop.example/ failed',
  ],
  ['at 10:20:06 with Next.js 16.5.0', 'at 10:20:06 with Next.js 16.5.0'],
];

describe('the scrub', () => {
  it.each(SCRUB_VECTORS)('logs %j as %j', (input, output) => {
    expect(describeError(new Error(input)).message).toBe(output);
  });

  it('logs a name without escape sequences, on one line', () => {
    const error = new Error('x');
    error.name = '\u001b[31mEvil\u001b[0m\nName';
    expect(describeError(error).name).toBe('Evil Name');
  });

  it('no line that logFailure writes holds a control character or an address', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [input] of SCRUB_VECTORS) {
      logFailure('x', new Error(input), { check: 'reach.fetch' });
    }
    expect(logged).toHaveBeenCalledTimes(SCRUB_VECTORS.length);
    for (const [line] of logged.mock.calls as [string][]) {
      const parsed: unknown = JSON.parse(line);
      for (const value of Object.values(parsed as Record<string, string>)) {
        expect(value).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
      }
      expect(line).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
    }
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

describe('a logger that never throws', () => {
  class GetterError extends Error {
    override get message(): string {
      throw new Error('no');
    }
  }

  // The gateway's message when it holds no credential (fact F11 of the Milestone 4 plan):
  // ANSI colour codes and blank lines.
  const GATEWAY_MESSAGE =
    '\u001b[1m\u001b[31mUnauthenticated request to AI Gateway.\u001b[0m\n\n' +
    'To authenticate, set the \u001b[33mAI_GATEWAY_API_KEY\u001b[0m environment variable with your API key.\n\n' +
    'Alternatively, you can use a provider module instead of the AI Gateway.\n\n' +
    'Learn more: \u001b[34mhttps://ai-sdk.dev/unauthenticated-ai-gateway\u001b[0m\n\n';

  const VALUES: [string, unknown, { name?: string; message?: string }][] = [
    [
      'a name that is a number',
      Object.assign(new Error('m'), { name: 42 }),
      { name: 'Error', message: 'm' },
    ],
    [
      'a name that is a symbol',
      Object.assign(new Error('m'), { name: Symbol('s') }),
      { name: 'Error', message: 'm' },
    ],
    [
      'a message whose toString throws',
      Object.assign(new Error('m'), {
        message: {
          toString() {
            throw new Error('no');
          },
        },
      }),
      { name: 'Error', message: '' },
    ],
    [
      'a message getter that throws',
      new GetterError(),
      { name: 'an error that could not be described', message: '' },
    ],
    [
      'a proxy whose prototype cannot be read',
      new Proxy(new Error('m'), {
        getPrototypeOf() {
          throw new Error('no');
        },
      }),
      { name: 'an error that could not be described', message: '' },
    ],
    ['the gateway error', new Error(GATEWAY_MESSAGE), { name: 'Error' }],
  ];

  it.each(VALUES)('describes %s', (_label, value, expected) => {
    const described = describeError(value);
    expect(described).toMatchObject(expected);
    expect(typeof described.name).toBe('string');
    expect(typeof described.message).toBe('string');
    expect(typeof errorText(value)).toBe('string');
  });

  it('gives every caller its own description of an undescribable error', () => {
    const value = new Proxy(new Error('m'), {
      getPrototypeOf() {
        throw new Error('no');
      },
    });
    const first = describeError(value);
    first.name = 'changed by a caller';
    expect(describeError(value)).toEqual({
      name: 'an error that could not be described',
      message: '',
    });
  });

  it.each(VALUES)('logs %s on one JSON line', (_label, value) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const text = logFailure('x', value);

    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as [string];
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({ event: 'x' });
    expect(text).toBe(errorText(value));
  });

  it("keeps the gateway's message on one line of at most 200 characters", () => {
    const { message } = describeError(new Error(GATEWAY_MESSAGE));
    expect(message).not.toMatch(/[\r\n]/);
    expect(message.length).toBeLessThanOrEqual(200);
    expect(message).toContain('Unauthenticated request to AI Gateway.');
  });

  it('returns its text when console.error throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {
      throw new Error('the console is closed');
    });
    expect(logFailure('x', new RangeError('too far'))).toBe(
      'RangeError: too far',
    );
  });
});
