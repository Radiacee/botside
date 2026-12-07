import Link from 'next/link';
import { PageShell } from '@/components/ui/page-shell';
import { PAGES, type PageId } from '@/lib/pages';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.tools);

const TOOLS: readonly PageId[] = ['toolRobots', 'toolProduct'];

export default function ToolsPage() {
  return (
    <PageShell
      title={PAGES.tools.title}
      width="report"
      lede="These are the generators the report uses, without a scan."
    >
      <ul data-part="tools" className="border-b border-rule">
        {TOOLS.map((id) => (
          <li
            key={id}
            className="grid gap-2 border-t-[1.5px] border-ink py-6 first:border-t-0 first:pt-0 md:grid-cols-[16rem_1fr] md:gap-8"
          >
            <h2 className="text-[1.25rem]">
              <Link href={PAGES[id].path}>{PAGES[id].title}</Link>
            </h2>
            <p className="measure text-ink-2">{PAGES[id].description}</p>
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
