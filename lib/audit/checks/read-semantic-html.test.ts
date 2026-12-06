import { describe, expect, it } from 'vitest';
import type { PageFacts } from '@/lib/types';
import {
  type DeepPartial,
  failFetch,
  makeSnapshot,
} from '@/test/helpers/snapshot';
import { check } from './read-semantic-html';

function page(facts: DeepPartial<PageFacts>) {
  return makeSnapshot({ page: { facts } });
}

describe('read.semantic-html', () => {
  it('is unknown when the page could not be read', () => {
    const out = check.run(
      makeSnapshot({ page: { result: failFetch('network'), facts: null } }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('passes one h1, a main landmark, a language and labelled content', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('pass');
    expect(out.fixIds).toBeUndefined();
    expect(out.details).toBeUndefined();
  });

  describe('issues', () => {
    it.each<[string, DeepPartial<PageFacts>, string]>([
      ['no h1', { h1: [] }, 'Main heading'],
      ['two h1 elements', { h1: ['Speckled mug', 'Reviews'] }, 'Main heading'],
      ['no main landmark', { landmarks: { main: 0 } }, 'Main landmark'],
      ['no lang attribute', { lang: null }, 'Language'],
      [
        'alt text on fewer than 80% of 3 or more images',
        { images: { total: 3, withAlt: 2 } },
        'Image alt text',
      ],
      [
        'a form control without a label',
        { formControls: { total: 1, labelled: 0 } },
        'Form labels',
      ],
    ])('warns about %s, with one detail', (_, facts, label) => {
      const out = check.run(page(facts));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['semantic-html']);
      expect(out.details).toHaveLength(1);
      expect(out.details?.[0]).toMatchObject({ label, status: 'warn' });
    });

    it('gives one detail per issue and never fails', () => {
      const out = check.run(
        page({
          h1: [],
          landmarks: { main: 0 },
          lang: null,
          images: { total: 10, withAlt: 0 },
          formControls: { total: 4, labelled: 0 },
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.details?.map((d) => d.label)).toEqual([
        'Main heading',
        'Main landmark',
        'Language',
        'Image alt text',
        'Form labels',
      ]);
    });

    it('names the issues in the summary', () => {
      const out = check.run(page({ h1: ['A', 'B'], landmarks: { main: 0 } }));
      expect(out.summary).toMatch(/2 h1 headings/);
      expect(out.summary).toMatch(/no main landmark/);
    });
  });

  describe('thresholds', () => {
    it('ignores alt text on fewer than 3 images', () => {
      expect(check.run(page({ images: { total: 2, withAlt: 0 } })).status).toBe(
        'pass',
      );
    });

    it('accepts alt text on exactly 80% of the images', () => {
      expect(check.run(page({ images: { total: 5, withAlt: 4 } })).status).toBe(
        'pass',
      );
    });

    it('accepts labels on exactly 80% of the form controls', () => {
      expect(
        check.run(page({ formControls: { total: 5, labelled: 4 } })).status,
      ).toBe('pass');
    });

    it('ignores a page without form controls', () => {
      expect(
        check.run(page({ formControls: { total: 0, labelled: 0 } })).status,
      ).toBe('pass');
    });
  });
});
