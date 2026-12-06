import { describe, expect, it } from 'vitest';
import { clip, managingPlatform } from './wording';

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
