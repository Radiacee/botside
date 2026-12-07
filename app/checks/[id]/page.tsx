import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { checkPageData, isCheckId } from '@/app/_data/checks';
import { CheckDocView } from '@/components/docs/check-doc';
import { getCheck } from '@/lib/audit/registry';
import { clip } from '@/lib/audit/wording';
import { CHECK_DOCS } from '@/lib/data/check-docs';
import { CHECK_IDS } from '@/lib/ids';
import { checkPath } from '@/lib/pages';
import { pageMetadata } from '../../_lib/metadata';

export const ensureStatic = 'navigation';

type Params = Promise<{ id: string }>;

export function generateStaticParams(): { id: string }[] {
  return CHECK_IDS.map((id) => ({ id }));
}

export async function generateMetadata(props: {
  params: Params;
}): Promise<Metadata> {
  const { id } = await props.params;
  if (!isCheckId(id)) return {};
  return pageMetadata({
    title: getCheck(id).title,
    description: clip(CHECK_DOCS[id].tests, 160),
    path: checkPath(id),
  });
}

// A value outside generateStaticParams() answers 404 (fact V5).
export default async function CheckPage(props: {
  params: Params;
}): Promise<ReactElement> {
  const { id } = await props.params;
  if (!isCheckId(id)) notFound();
  return <CheckDocView data={await checkPageData(id)} />;
}
