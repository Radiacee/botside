import type { Metadata } from 'next';

const SHARE_IMAGE = '/opengraph-image';

/**
 * A page's metadata: title, description, canonical path and share card. The share image is
 * named again here because a page that sets `openGraph` loses the root's (fact V11).
 */
export function pageMetadata(page: {
  title: string;
  description: string;
  path: string;
  index?: boolean;
}): Metadata {
  const { title, description, path } = page;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: 'Botside',
      type: 'website',
      images: [
        {
          url: SHARE_IMAGE,
          width: 1200,
          height: 630,
          alt: 'Botside: see your site from the bot side',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [SHARE_IMAGE],
    },
    ...(page.index === false
      ? { robots: { index: false, follow: false } }
      : {}),
  };
}
