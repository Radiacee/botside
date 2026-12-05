import { describe, expect, it } from 'vitest';
import { checkUrl, isSelfScan, normalizeInput } from './url-policy';

const LONG_URL = `https://example.com/${'a'.repeat(2_100 - 'https://example.com/'.length)}`;

describe('normalizeInput', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    [
      'HTTPS://Example.COM/a?utm_source=x&b=1#frag',
      'https://example.com/a?b=1',
    ],
    ['https://example.com./x', 'https://example.com/x'],
    ['  example.com/path  ', 'https://example.com/path'],
    ['https://example.com:443/', 'https://example.com/'],
    ['http://example.com/', 'http://example.com/'],
  ])('accepts %j as %s', (raw, normalized) => {
    const verdict = normalizeInput(raw);
    expect(verdict).toMatchObject({ ok: true, normalized });
    if (verdict.ok) expect(verdict.url.href).toBe(normalized);
  });

  it('converts an internationalised host to punycode', () => {
    const verdict = normalizeInput('https://bücher.example/');
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      expect(verdict.url.hostname).toBe('xn--bcher-kva.example');
      expect(verdict.normalized).toBe('https://xn--bcher-kva.example/');
    }
  });

  it.each([
    '',
    'not a url',
    'ftp://example.com',
    'javascript:alert(1)',
    'mailto:someone@example.com',
    LONG_URL,
  ])('rejects %j as invalid-url', (raw) => {
    expect(normalizeInput(raw)).toMatchObject({
      ok: false,
      code: 'invalid-url',
    });
  });

  it.each([
    'https://user:pass@example.com/',
    'http://example.com:8080/',
    'https://example.com:444/',
    'example.com:8080',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://017700000001/',
    'http://localhost/',
    'http://intranet/',
    'http://printer.local/',
    'http://db.internal/',
    'http://x.localhost/',
  ])('rejects %j as blocked-url', (raw) => {
    expect(normalizeInput(raw)).toMatchObject({
      ok: false,
      code: 'blocked-url',
    });
  });

  it('gives a reason with every rejection', () => {
    const verdict = normalizeInput('http://printer.local/');
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).not.toBe('');
  });
});

describe('checkUrl', () => {
  it('requires an absolute URL', () => {
    expect(checkUrl('example.com')).toMatchObject({
      ok: false,
      code: 'invalid-url',
    });
  });

  it('accepts a URL object and leaves it unchanged', () => {
    const input = new URL('https://Example.com./a?gclid=1#top');
    const verdict = checkUrl(input);
    expect(verdict).toMatchObject({
      ok: true,
      normalized: 'https://example.com/a',
    });
    expect(input.href).toBe('https://example.com./a?gclid=1#top');
  });

  it('strips only tracking parameters and keeps the rest as written', () => {
    expect(
      checkUrl('https://example.com/?q=a%20b&utm_medium=x&flag&fbclid=y'),
    ).toMatchObject({
      ok: true,
      normalized: 'https://example.com/?q=a%20b&flag',
    });
    expect(
      checkUrl('https://example.com/a?utm_source=x&utm_campaign=y'),
    ).toMatchObject({ ok: true, normalized: 'https://example.com/a' });
  });
});

describe('isSelfScan', () => {
  const self = ['https://botside.example'];

  it.each([
    ['https://botside.example/report?url=x', true],
    ['https://botside.example/api/audit', true],
    ['https://botside.example/', false],
    ['https://other.example/report?url=x', false],
    ['http://botside.example/api/audit', true],
    ['https://botside.example/%72eport', true],
    ['https://botside.example//api/audit', true],
    ['https://botside.example/reports', false],
    ['https://botside.example./report', true],
  ])('%s → %s', (url, expected) => {
    expect(isSelfScan(new URL(url), self)).toBe(expected);
  });
});
