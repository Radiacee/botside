import { describe, expect, it } from 'vitest';
import { looksLikeHtml } from './sniff';

describe('looksLikeHtml', () => {
  it('recognises an HTML body', () => {
    expect(looksLikeHtml('<!DOCTYPE html><html>')).toBe(true);
    expect(looksLikeHtml('<HTML lang="en">')).toBe(true);
    expect(looksLikeHtml('<head><title>x</title>')).toBe(true);
    expect(looksLikeHtml('<body>x</body>')).toBe(true);
  });

  it('skips a byte order mark and leading whitespace', () => {
    expect(looksLikeHtml('\uFEFF\n  <!doctype html>')).toBe(true);
  });

  it('rejects other text', () => {
    expect(looksLikeHtml('User-agent: *')).toBe(false);
    expect(looksLikeHtml('<?xml version="1.0"?><urlset>')).toBe(false);
    expect(looksLikeHtml('')).toBe(false);
  });

  it('trusts an HTML content type', () => {
    expect(looksLikeHtml('x', 'text/html; charset=utf-8')).toBe(true);
    expect(looksLikeHtml('x', 'Text/HTML')).toBe(true);
    expect(looksLikeHtml('x', 'application/xhtml+xml')).toBe(true);
  });

  it('judges the body when the content type is not HTML', () => {
    expect(looksLikeHtml('{"ucp":{}}', 'application/json')).toBe(false);
    expect(looksLikeHtml('<html>', 'text/plain')).toBe(true);
    expect(looksLikeHtml('User-agent: *', null)).toBe(false);
  });
});
