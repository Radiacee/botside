import { PageShell } from '@/components/ui/page-shell';
import { PAGES } from '@/lib/pages';
import { pageMetadata } from './_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.home);

// A placeholder until the landing page (Milestone 3, Task 13).
export default function Home() {
  return (
    <PageShell title="Botside" lede="See your site from the bot side.">
      {null}
    </PageShell>
  );
}
