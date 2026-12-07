import { describe, expect, it } from 'vitest';
import { asPlatform, firstValue, readReportParams } from './params';

describe('firstValue', () => {
  it('trims the value and takes the first of several', () => {
    expect(firstValue({ url: ' example.com ' }, 'url')).toBe('example.com');
    expect(firstValue({ url: ['a.example', 'b.example'] }, 'url')).toBe(
      'a.example',
    );
  });

  it('is null when the key is absent or empty', () => {
    expect(firstValue({}, 'url')).toBeNull();
    expect(firstValue({ url: undefined }, 'url')).toBeNull();
    expect(firstValue({ url: '   ' }, 'url')).toBeNull();
    expect(firstValue({ url: [] }, 'url')).toBeNull();
  });

  it('reads no inherited property', () => {
    expect(firstValue({}, 'toString')).toBeNull();
    expect(firstValue({}, '__proto__')).toBeNull();
  });
});

describe('asPlatform', () => {
  it.each(['Shopify', 'evil', '__proto__', 'toString', '', null])(
    'refuses %j',
    (value) => {
      expect(asPlatform(value)).toBeNull();
    },
  );

  it('accepts a platform id', () => {
    expect(asPlatform('webflow')).toBe('webflow');
  });
});

describe('readReportParams', () => {
  it('reads every parameter', () => {
    expect(
      readReportParams({
        url: ' example.com ',
        platform: 'webflow',
        rescan: '1',
        catalog: 'busy',
        summary: 'rate-limited',
        sort: 'title',
      }),
    ).toEqual({
      url: 'example.com',
      platform: 'webflow',
      rescan: true,
      catalogNotice: 'busy',
      summaryNotice: 'rate-limited',
      sort: 'title',
    });
  });

  it('falls back for what is missing or unknown', () => {
    expect(readReportParams({})).toEqual({
      url: null,
      platform: null,
      rescan: false,
      catalogNotice: null,
      summaryNotice: null,
      sort: 'gaps',
    });
    expect(
      readReportParams({
        url: '',
        platform: 'Shopify',
        rescan: 'true',
        catalog: '<script>',
        summary: '<script>',
        sort: 'price',
      }),
    ).toEqual({
      url: null,
      platform: null,
      rescan: false,
      catalogNotice: null,
      summaryNotice: null,
      sort: 'gaps',
    });
  });

  it('takes the first url of several', () => {
    expect(readReportParams({ url: ['a.example', 'b.example'] }).url).toBe(
      'a.example',
    );
  });

  it('turns on rescan for the value 1 only', () => {
    for (const value of ['0', 'yes', 'true', '']) {
      expect(readReportParams({ rescan: value }).rescan, value).toBe(false);
    }
    expect(readReportParams({ rescan: '1' }).rescan).toBe(true);
  });

  it('accepts only the four catalog notices', () => {
    expect(readReportParams({ catalog: '1' }).catalogNotice).toBeNull();
    expect(readReportParams({ catalog: 'not-shopify' }).catalogNotice).toBe(
      'not-shopify',
    );
  });

  it('accepts only the two summary notices', () => {
    for (const value of ['1', '<script>', 'busy']) {
      expect(
        readReportParams({ summary: value }).summaryNotice,
        value,
      ).toBeNull();
    }
    expect(readReportParams({ summary: 'rate-limited' }).summaryNotice).toBe(
      'rate-limited',
    );
    expect(readReportParams({ summary: 'no-report' }).summaryNotice).toBe(
      'no-report',
    );
  });
});
