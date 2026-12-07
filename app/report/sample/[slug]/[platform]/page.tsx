import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { PLATFORMS } from '@/lib/ids';
import { SAMPLE_SLUGS } from '@/lib/pages';
import { asPlatform } from '@/lib/report/params';
import { SampleReport, sampleMetadata, sampleSlugOf } from '../../_sample';

export const ensureStatic = 'navigation';

type Params = Promise<{ slug: string; platform: string }>;

export function generateStaticParams(): { slug: string; platform: string }[] {
  return SAMPLE_SLUGS.flatMap((slug) =>
    PLATFORMS.map((platform) => ({ slug, platform })),
  );
}

export async function generateMetadata(props: {
  params: Params;
}): Promise<Metadata> {
  const params = await props.params;
  const slug = sampleSlugOf(params.slug);
  if (slug === null || asPlatform(params.platform) === null) return {};
  return sampleMetadata(slug);
}

// A sample on another platform's fixes, switched by path because a static page cannot read
// `?platform=`. A value outside generateStaticParams() answers 404 (fact V5).
export default async function SamplePlatformPage(props: {
  params: Params;
}): Promise<ReactElement> {
  const params = await props.params;
  const slug = sampleSlugOf(params.slug);
  const platform = asPlatform(params.platform);
  if (slug === null || platform === null) notFound();
  return <SampleReport slug={slug} platform={platform} />;
}
