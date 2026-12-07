import Link from 'next/link';
import type { ReactElement } from 'react';
import { AUTHOR } from '@/lib/config';
import { FOOTER_NAV, PAGES } from '@/lib/pages';
import { repoUrl } from '@/lib/site';

/** The footer: the site's pages, who built it, and what it does not do. */
export function SiteFooter(): ReactElement {
  const repo = repoUrl();
  return (
    <footer data-ui="site-footer" className="px-5 md:px-8 xl:px-12">
      <div className="mx-auto grid w-full max-w-[72rem] gap-8 py-10 text-[0.9375rem] md:grid-cols-[1fr_auto] md:items-start">
        <div className="grid gap-2">
          <p className="text-ink">
            Built by {AUTHOR.name}.{' '}
            <a href={AUTHOR.hireUrl} rel="noopener">
              Hire the author
            </a>
            {repo === null ? null : (
              <>
                {' · '}
                <a href={repo} rel="noopener">
                  Source code
                </a>
              </>
            )}
          </p>
          <p className="measure">
            Open source under the MIT licence. No accounts, no cookies, no
            analytics.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="label-mono flex flex-wrap gap-x-6 gap-y-1 md:justify-end">
            {FOOTER_NAV.map((id) => (
              <li key={id}>
                <Link href={PAGES[id].path} className="inline-block py-2">
                  {PAGES[id].title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
