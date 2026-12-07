import type { ReactElement, ReactNode } from 'react';

/**
 * A section of the landing page, set like a page of a lab report: a heavy rule, the heading
 * in the left column and the content in the right one from 1024px, stacked below.
 */
export function MarketingSection(props: {
  id: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const headingId = `${props.id}-title`;
  return (
    <section
      id={props.id}
      aria-labelledby={headingId}
      data-ui="landing-section"
      className="grid scroll-mt-6 gap-8 border-t-[1.5px] border-ink pt-8 pb-16 md:pb-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
    >
      <div className="grid content-start gap-4">
        <h2 id={headingId} className="max-w-[18ch]">
          {props.title}
        </h2>
        {props.intro === undefined ? null : (
          <div className="max-w-[34ch] text-ink-2">{props.intro}</div>
        )}
      </div>
      <div className="min-w-0">{props.children}</div>
    </section>
  );
}
