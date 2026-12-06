import { describe, expect, it } from 'vitest';
import type { Platform } from '@/lib/ids';
import type { PageFacts } from '@/lib/types';
import {
  type DeepPartial,
  failFetch,
  makeSnapshot,
} from '@/test/helpers/snapshot';
import { check } from './read-metadata-in-head';

const OG = {
  'og:title': 'Healthy Example',
  'og:description': 'Plain pages that every crawler can read.',
  'og:image': 'https://healthy.example/images/share.jpg',
  'og:type': 'website',
};

function page(facts: DeepPartial<PageFacts>, platform: Platform = 'html') {
  return makeSnapshot({ detection: { platform }, page: { facts } });
}

describe('read.metadata-in-head', () => {
  it('is unknown when the page could not be read', () => {
    const out = check.run(
      makeSnapshot({ page: { result: failFetch('timeout'), facts: null } }),
    );
    expect(out.status).toBe('unknown');
    expect(out.fixIds).toBeUndefined();
  });

  it('fails a page without a title anywhere', () => {
    const out = check.run(page({ title: null }));
    expect(out.status).toBe('fail');
    expect(out.fixIds).toEqual(['meta-open-graph']);
    expect(out.data).toEqual({ missing: ['title'], inBodyOnly: [] });
  });

  describe('metadata only in the body', () => {
    const streamed: DeepPartial<PageFacts> = {
      og: OG,
      metaInBody: [
        'title',
        'description',
        'og:title',
        'og:description',
        'og:image',
        'og:type',
      ],
    };

    it('warns with the htmlLimitedBots fix on Next.js', () => {
      const out = check.run(page(streamed, 'nextjs'));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['next-metadata-in-head']);
      expect(out.data).toEqual({
        missing: [],
        inBodyOnly: [
          'title',
          'description',
          'og:title',
          'og:description',
          'og:image',
        ],
      });
      expect(out.summary).toMatch(/Next\.js/);
    });

    it('warns with the metadata fix on other platforms', () => {
      const out = check.run(page({ metaInBody: ['description'] }, 'wordpress'));
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['meta-open-graph']);
      expect(out.data).toEqual({ missing: [], inBodyOnly: ['description'] });
    });

    it('ignores optional tags found only in the body', () => {
      const out = check.run(page({ metaInBody: ['og:type', 'og:url'] }));
      expect(out.status).toBe('pass');
      expect(out.data).toEqual({ missing: [], inBodyOnly: [] });
    });

    it('also offers the metadata fix on Next.js when a required item is absent', () => {
      const out = check.run(
        page(
          {
            og: {
              'og:title': OG['og:title'],
              'og:description': OG['og:description'],
            },
            metaInBody: ['title'],
          },
          'nextjs',
        ),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['next-metadata-in-head', 'meta-open-graph']);
      expect(out.data).toEqual({
        missing: ['og:image'],
        inBodyOnly: ['title'],
      });
    });
  });

  it('warns about an absent required item', () => {
    const out = check.run(
      page({
        og: {
          'og:title': OG['og:title'],
          'og:description': OG['og:description'],
        },
      }),
    );
    expect(out.status).toBe('warn');
    expect(out.fixIds).toEqual(['meta-open-graph']);
    expect(out.data).toEqual({ missing: ['og:image'], inBodyOnly: [] });
    expect(out.summary).toMatch(/Open Graph image/);
  });

  it('warns about an absent description', () => {
    const out = check.run(page({ metaDescription: null }, 'nextjs'));
    expect(out.status).toBe('warn');
    expect(out.fixIds).toEqual(['meta-open-graph']);
    expect(out.data).toEqual({ missing: ['description'], inBodyOnly: [] });
  });

  it('passes when every required item is in the head', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('pass');
    expect(out.fixIds).toBeUndefined();
    expect(out.data).toEqual({ missing: [], inBodyOnly: [] });
  });

  it('has one detail per required item', () => {
    const out = check.run(page({ metaInBody: ['og:image'] }));
    expect(out.details?.map((d) => [d.label, d.status])).toEqual([
      ['Title', 'pass'],
      ['Meta description', 'pass'],
      ['Open Graph title', 'pass'],
      ['Open Graph description', 'pass'],
      ['Open Graph image', 'warn'],
    ]);
  });
});
