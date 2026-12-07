import Link from 'next/link';
import type { ReactElement } from 'react';
import type { PlatformTab } from '@/lib/report/view-types';

/**
 * The platforms a fix or a report can be shown for, as links. A link to a sample report
 * or another static page is a `next/link`; anything else, `/report?…` above all, is a
 * plain `<a>` (U1). Null for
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
              {usesClientLink(tab.href) ? (
                <Link href={tab.href} aria-current={current}>
                  {content}
                </Link>
              ) : (
                <a href={tab.href} aria-current={current}>
                  {content}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Whether a tab's link may be a next/link: a sample report, or another of Botside's own
 * pages outside `/report`. Anything else, `/report?…` above all, is a plain `<a>` (U1).
 */
export function usesClientLink(href: string): boolean {
  if (href.startsWith('/report/sample/')) return true;
  return (
    href.startsWith('/') &&
    !href.startsWith('//') &&
    !href.startsWith('/report')
  );
}
