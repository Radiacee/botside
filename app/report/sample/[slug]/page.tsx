import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { SAMPLE_SLUGS } from '@/lib/pages';
import { SampleReport, sampleMetadata, sampleSlugOf } from '../_sample';

export const ensureStatic = 'navigation';

type Params = Promise<{ slug: string }>;

export function generateStaticParams(): { slug: string }[] {
  return SAMPLE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata(props: {
  params: Params;
}): Promise<Metadata> {
  const slug = sampleSlugOf((await props.params).slug);
  return slug === null ? {} : sampleMetadata(slug);
}

// A sample on its detected platform; a value outside generateStaticParams() answers 404 (fact V5).
export default async function SamplePage(props: {
  params: Params;
}): Promise<ReactElement> {
  const slug = sampleSlugOf((await props.params).slug);
  if (slug === null) notFound();
  return <SampleReport slug={slug} platform={null} />;
}
