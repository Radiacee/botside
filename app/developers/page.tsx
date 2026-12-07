import type { ReactElement } from 'react';
import { DevelopersDoc } from '@/components/docs/developers-doc';
import { PAGES } from '@/lib/pages';
import { developersData } from '../_data/developers';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.developers);

export default async function DevelopersPage(): Promise<ReactElement> {
  return <DevelopersDoc data={await developersData()} />;
}
