import Link from 'next/link';
import type { ReactElement } from 'react';
import { HEADER_NAV, PAGES } from '@/lib/pages';

/** The wordmark and the site navigation. */
export function SiteHeader(): ReactElement {
  return (
    <header data-ui="site-header" className="px-5 md:px-8 xl:px-12">
      <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center justify-between gap-x-8 gap-y-2 py-4">
        <Link href="/" data-ui="wordmark">
          <span data-part="mark" aria-hidden="true" />
          <span>
            <span data-part="bot">Bot</span>side
          </span>
        </Link>
        <nav aria-label="Site">
          <ul className="label-mono flex flex-wrap gap-x-6 gap-y-1">
            {HEADER_NAV.map((id) => (
              <li key={id}>
                <Link href={PAGES[id].path} className="inline-block py-2">
                  {PAGES[id].title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
