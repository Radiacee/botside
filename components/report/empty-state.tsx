import type { ReactElement } from 'react';
import { UrlForm } from '@/components/ui/url-form';

/** The report page without an address: the form that asks for one. */
export function EmptyState(): ReactElement {
  return (
    <section data-ui="empty-state" className="grid gap-6">
      <p className="measure text-ink-2">
        Enter the address of a page to see what an AI crawler receives from it.
      </p>
      <UrlForm />
    </section>
  );
}
