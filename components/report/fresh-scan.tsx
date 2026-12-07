import type { ReactElement } from 'react';
import { SubmitButton } from '@/components/ui/button';
import type { Platform } from '@/lib/ids';
import { PAGES } from '@/lib/pages';

/**
 * An address without a cached report: Botside asks before it scans (U1), with a same-origin
 * GET form whose submission is the reader's own navigation.
 */
export function FreshScan(props: {
  url: string;
  platform: Platform | null;
}): ReactElement {
  return (
    <section data-ui="fresh-scan" className="grid gap-5">
      <h2>No report is cached for this address</h2>
      <p
        data-part="url"
        className="bot-text w-fit max-w-full border border-rule bg-paper-2 px-3 py-2 [overflow-wrap:anywhere]"
      >
        {props.url}
      </p>
      <p className="measure">
        Botside scans only when you ask from this page, so link previews and
        crawlers cannot make it fetch a site.
      </p>
      <form method="get" action={PAGES.report.path}>
        <input type="hidden" name="url" value={props.url} />
        {props.platform === null ? null : (
          <input type="hidden" name="platform" value={props.platform} />
        )}
        <SubmitButton>Run a fresh scan</SubmitButton>
      </form>
      <p className="measure text-sm text-ink-2">
        If this button brings you back here, your browser does not send the
        Fetch Metadata and Referer headers Botside needs. Use a current browser
        with its default privacy settings.
      </p>
    </section>
  );
}
