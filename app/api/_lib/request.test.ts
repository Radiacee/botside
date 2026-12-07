import { describe, expect, it } from 'vitest';
import { fileHost, readText } from './request';

function post(body: BodyInit | null, headers: Record<string, string> = {}) {
  return new Request('http://127.0.0.1/api/x', {
    method: 'POST',
    body,
    headers,
  });
}

describe('readText', () => {
  it('reads a UTF-8 body within the limit', async () => {
    expect(await readText(post('url=caf%C3%A9 é'), 64)).toBe('url=caf%C3%A9 é');
    expect(await readText(post(null), 64)).toBe('');
  });

  it('refuses a body over the limit, by its content-length or by what it sends', async () => {
    expect(
      await readText(post('x', { 'content-length': '65' }), 64),
    ).toBeNull();
    expect(await readText(post('x'.repeat(65)), 64)).toBeNull();
  });

  it('throws on a body that is not UTF-8', async () => {
    await expect(
      readText(post(new Uint8Array([0xff, 0xfe])), 64),
    ).rejects.toThrow();
  });
});

describe('fileHost', () => {
  it('keeps a plain host and replaces anything else', () => {
    expect(fileHost('https://lumen-candle.example/products/x')).toBe(
      'lumen-candle.example',
    );
    expect(fileHost('http://[::1]/')).toBe('report');
    expect(fileHost('not a url')).toBe('report');
  });
});
