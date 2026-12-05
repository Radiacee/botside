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
      title: 'Too many scans',
    });
  });

  it('includes the detail when one is given', async () => {
    const res = problem(400, 'invalid-url', 'Invalid URL', {
      detail: 'Enter a full web address.',
    });

    expect(await res.json()).toEqual({
      type: 'about:blank',
      status: 400,
      code: 'invalid-url',
      title: 'Invalid URL',
      detail: 'Enter a full web address.',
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
