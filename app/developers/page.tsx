import { PageShell } from '@/components/ui/page-shell';
import { PAGES } from '@/lib/pages';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.developers);

/** A placeholder: Task 6 of Milestone 4 writes the page. */
export default function DevelopersPage() {
  return (
    <PageShell title={PAGES.developers.title} width="text">
      <p>This page will document the JSON API and the MCP endpoint.</p>
    </PageShell>
  );
}
