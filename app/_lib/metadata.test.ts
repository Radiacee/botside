import { describe, expect, it } from 'vitest';
import { PAGES } from '@/lib/pages';
import { pageMetadata } from './metadata';

const SHARE_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'Botside: see your site from the bot side',
};

describe('pageMetadata', () => {
  it('gives the title, description, canonical path and share card of a page', () => {
    const { title, description, path } = PAGES.methodology;
    expect(pageMetadata(PAGES.methodology)).toEqual({
      title,
      description,
      alternates: { canonical: path },
      openGraph: {
        title,
        description,
        url: path,
        siteName: 'Botside',
        type: 'website',
        images: [SHARE_IMAGE],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: ['/opengraph-image'],
      },
    });
  });

  it('keeps a page out of search engines when index is false', () => {
    const metadata = pageMetadata({ ...PAGES.styleguide, index: false });
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates).toEqual({ canonical: '/styleguide' });
  });

  it('adds no robots rule when index is true or left out', () => {
    expect(pageMetadata(PAGES.about)).not.toHaveProperty('robots');
    expect(pageMetadata({ ...PAGES.about, index: true })).not.toHaveProperty(
      'robots',
    );
  });
});
