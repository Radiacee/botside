import { describe, expect, it } from 'vitest';
import type { FetchErrorCode } from '@/lib/types';
import { failFetch, okFetch } from '@/test/helpers/snapshot';
import { auxFileResponse } from './aux-file';

const FILE_URL = 'https://shop.example/llms.txt';

describe('auxFileResponse', () => {
  it.each([200, 203, 299])('returns a %i response to read', (status) => {
    const result = okFetch(FILE_URL, '# Shop', { status });
    expect(auxFileResponse(result)).toBe(result);
  });

  it.each([404, 410])('reads a %i as an absent file', (status) => {
    expect(auxFileResponse(okFetch(FILE_URL, 'Not found', { status }))).toBe(
      'absent',
    );
  });

  it.each([301, 304, 400, 401, 403, 406, 429, 451, 500, 503])(
    'cannot tell from a %i',
    (status) => {
      expect(auxFileResponse(okFetch(FILE_URL, 'No', { status }))).toBe(
        'unknown',
      );
    },
  );

  it.each<FetchErrorCode>([
    'dns',
    'timeout',
    'network',
    'robots-disallowed',
    'budget-exceeded',
  ])('cannot tell from a %s failure', (code) => {
    expect(auxFileResponse(failFetch(code))).toBe('unknown');
  });

  it('cannot tell from a failed fetch that carries a 404', () => {
    expect(auxFileResponse(failFetch('bad-content-type', 404))).toBe('unknown');
  });

  it('cannot tell without a fetch', () => {
    expect(auxFileResponse(null)).toBe('unknown');
  });
});
