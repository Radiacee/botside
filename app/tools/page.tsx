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
            className="grid gap-2 border-t border-rule py-6 first:border-t-0 first:pt-0 md:grid-cols-[16rem_1fr] md:gap-8"
          >
            <h2 className="text-[1.25rem]">
              <Link href={PAGES[id].path}>{PAGES[id].title}</Link>
            </h2>
            <p className="measure text-ink-2">{PAGES[id].description}</p>
          </li>
        ))}
      </ul>
      <p className="measure mt-8">
        Each generator writes the general version of a fix: the code a report
        would offer, with nothing in it that only a scan could know. Choose a
        platform and the options, and the page builds the result from its own
        address: it fetches nothing, and a result can be bookmarked or shared as
        a link. To see which fixes a real page needs, scan it; the report then
        fills in what it found on that page.
      </p>
    </PageShell>
  );
}
