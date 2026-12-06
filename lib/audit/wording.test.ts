import { describe, expect, it } from 'vitest';
import { clip, listPhrase, managingPlatform } from './wording';

describe('listPhrase', () => {
  it('joins items as an English list', () => {
    expect(listPhrase([])).toBe('');
    expect(listPhrase(['Product'])).toBe('Product');
    expect(listPhrase(['Product', 'Offer'])).toBe('Product and Offer');
    expect(listPhrase(['Product', 'Offer', 'Brand'])).toBe(
      'Product, Offer and Brand',
    );
  });

  it('counts the items past the maximum instead of listing them', () => {
    expect(listPhrase(['a', 'b', 'c', 'd', 'e'], 3)).toBe('a, b, c and 2 more');
    expect(listPhrase(['a', 'b', 'c'], 3)).toBe('a, b and c');
  });
});

describe('clip', () => {
  it('collapses white space', () => {
    expect(clip('  Product \n\t Group ')).toBe('Product Group');
  });

  it('cuts a long string and marks the cut', () => {
    expect(clip('abcdefghij', 5)).toBe('abcd…');
    expect(clip('abcde', 5)).toBe('abcde');
    expect(clip('x'.repeat(100_000))).toHaveLength(80);
  });

  it('never cuts a character in half', () => {
    expect(clip('abc😀def', 5)).toBe('abc…');
  });
});

describe('managingPlatform', () => {
  it('names the platform that manages a check', () => {
    expect(managingPlatform('shopify', 'agents.ucp-profile')).toBe('Shopify');
    expect(managingPlatform('shopify', 'agents.discovery-files')).toBe(
      'Shopify',
    );
  });

  it('is null when the platform does not manage the check', () => {
    expect(managingPlatform('shopify', 'google.organization')).toBeNull();
    expect(managingPlatform('wordpress', 'agents.ucp-profile')).toBeNull();
    expect(managingPlatform('html', 'agents.discovery-files')).toBeNull();
  });
});
