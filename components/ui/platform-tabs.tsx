import Link from 'next/link';
import type { ReactElement } from 'react';
import type { PlatformTab } from '@/lib/report/view-types';

/**
 * The platforms a fix or a report can be shown for, as links. A link into `/report?…` is a
 * plain `<a>` (U1); a link to a static page (a sample report) is a `next/link`. Null for
 * fewer than two tabs: there is nothing to switch between.
 */
export function PlatformTabs(props: {
  tabs: PlatformTab[];
  label: string;
}): ReactElement | null {
  if (props.tabs.length < 2) return null;
  return (
    <nav data-ui="tabs" aria-label={props.label}>
      <ul>
        {props.tabs.map((tab) => {
          const content = (
            <>
              {tab.label}
              {tab.detected ? <span data-part="detected">detected</span> : null}
            </>
          );
          const current = tab.current ? 'true' : undefined;
          return (
            <li key={tab.platform}>
              {isReportLink(tab.href) ? (
                <a href={tab.href} aria-current={current}>
                  {content}
                </a>
              ) : (
                <Link href={tab.href} aria-current={current}>
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// A link that may start a scan: never a next/link (U1).
function isReportLink(href: string): boolean {
  return (
    href === '/report' ||
    href.startsWith('/report?') ||
    href.startsWith('/report#')
  );
}
