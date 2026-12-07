import type { ReactElement } from 'react';
import { ButtonLink } from '@/components/ui/button';
import type { ReportView } from '@/lib/report/view-types';

/** The last word of a report: the author can do the fixes. */
export function FooterCta(props: { hire: ReportView['hire'] }): ReactElement {
  return (
    <section
      data-ui="footer-cta"
      aria-labelledby="footer-cta-heading"
      className="mt-16 grid gap-4 border-y-[1.5px] border-ink py-8"
    >
      <h2 id="footer-cta-heading">Want these fixes done for you?</h2>
      <p className="measure text-ink-2">
        Botside is built by {props.hire.name}, a web developer who works on
        Shopify, Webflow, WordPress and Next.js sites.
      </p>
      <div>
        <ButtonLink href={props.hire.url}>Hire the author</ButtonLink>
      </div>
    </section>
  );
}
