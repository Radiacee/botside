import { STATUS_CODES } from 'node:http';
import { describe, expect, it } from 'vitest';
import { problem } from './problem';

describe('problem', () => {
  it('builds an RFC 9457 problem response that is never cached', async () => {
    const res = problem(429, 'rate-limited', 'Too many scans', {
      headers: { 'Retry-After': '30' },
    });

    expect(res.status).toBe(429);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(res.headers.get('retry-after')).toBe('30');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      type: 'about:blank',
      status: 429,
      code: 'rate-limited',
      title: 'Too Many Requests',
      detail: 'Too many scans',
    });
  });

  it.each([
    [400, 'Bad Request'],
    [403, 'Forbidden'],
    [404, 'Not Found'],
    [405, 'Method Not Allowed'],
    [415, 'Unsupported Media Type'],
    [429, 'Too Many Requests'],
    [500, 'Internal Server Error'],
    [502, 'Bad Gateway'],
    [503, 'Service Unavailable'],
    [504, 'Gateway Timeout'],
  ])(
    'titles a %i response with its reason phrase, %s',
    async (status, phrase) => {
      const body = await problem(status, 'some-code', 'A message.').json();
      expect(body.title).toBe(phrase);
    },
  );

  it('titles every error status with the reason phrase Node gives it', async () => {
    const titles: Record<number, string> = {};
    const phrases: Record<number, string | undefined> = {};
    for (const status of Object.keys(STATUS_CODES).map(Number)) {
      // Problem responses report errors: 4xx and 5xx.
      if (status < 400) continue;
      const body = await problem(status, 'some-code', 'A message.').json();
      titles[status] = body.title;
      phrases[status] = STATUS_CODES[status];
    }
    expect(Object.keys(titles).length).toBeGreaterThan(30);
    expect(titles).toEqual(phrases);
  });

  it('falls back to a generic title for other statuses', async () => {
    const body = await problem(499, 'some-code', 'A message.').json();
    expect(body.title).toBe('Error');
  });

  it('follows the message with the detail, separated by a space', async () => {
    const res = problem(400, 'invalid-url', 'That URL cannot be scanned.', {
      detail: 'Enter a full web address.',
    });

    expect(await res.json()).toEqual({
      type: 'about:blank',
      status: 400,
      code: 'invalid-url',
      title: 'Bad Request',
      detail: 'That URL cannot be scanned. Enter a full web address.',
    });
  });

  it('keeps its content type and no-store when extra headers name them', () => {
    const res = problem(503, 'busy', 'Busy', {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'max-age=60',
        'Retry-After': '5',
      },
    });

    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('retry-after')).toBe('5');
  });
});
