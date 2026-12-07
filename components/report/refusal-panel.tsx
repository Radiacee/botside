import type { ReactElement } from 'react';
import { UrlForm } from '@/components/ui/url-form';

/** Why Botside did not scan, and the form to try another address. */
export function RefusalPanel(props: {
  code: string;
  message: string;
  defaultUrl?: string;
}): ReactElement {
  return (
    <section data-ui="refusal" data-code={props.code} className="grid gap-6">
      <p
        data-part="message"
        className="measure border-l-[1.5px] border-ink pl-4 text-lg"
      >
        {props.message}
      </p>
      <UrlForm defaultValue={props.defaultUrl} />
    </section>
  );
}
