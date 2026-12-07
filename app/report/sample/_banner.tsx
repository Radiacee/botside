import type { ReactElement } from 'react';
import { Notice } from '@/components/ui/notice';

/** The first thing on a sample report: the site is made up, the output is real. */
export function SampleBanner(props: {
  brand: string;
  host: string;
}): ReactElement {
  return (
    <div data-ui="sample-banner" className="mb-2">
      <Notice>
        <p>
          Sample report. {props.brand} is a fictional site that ships with
          Botside, and {props.host} does not exist. Everything below is the
          engine&apos;s real output for it.
        </p>
      </Notice>
    </div>
  );
}
