import type { ReactElement } from 'react';
import { PlatformTabs } from '@/components/ui/platform-tabs';
import { SnippetBlock } from '@/components/ui/snippet';
import { FIX_META } from '@/lib/fixes/meta';
import type { FixView } from '@/lib/report/view-types';

/**
 * One fix: its title, effort and role, why it helps, the platforms it has a version for, and
 * the version for the platform shown. The accessible names of the tabs and the code come from
 * the fix kit's own titles by id, so no text of the view ever reaches an attribute (U2).
 */
export function FixCard(props: { fix: FixView }): ReactElement {
  const { fix } = props;
  const name = FIX_META[fix.id].title;
  return (
    <section
      data-ui="fix"
      data-fix={fix.id}
      id={fix.anchor}
      className="mt-5 grid gap-3 border-l-[1.5px] border-ink pl-4 md:pl-5"
    >
      <h4 className="text-[1.0625rem]">Fix: {fix.title}</h4>
      <p data-part="effort" className="label-mono text-ink-2">
        {fix.effort} · {fix.role}
      </p>
      <p data-part="why" className="measure">
        {fix.why}
      </p>
      <PlatformTabs tabs={fix.tabs} label={`Platform for ${name}`} />
      {fix.snippet === null ? (
        <p data-part="no-version" className="text-ink-2">
          There is no {fix.platformName} version of this fix.
        </p>
      ) : (
        <SnippetBlock
          snippet={fix.snippet}
          label={`${fix.platformName} version of ${name}`}
          caveatLevel={5}
        />
      )}
    </section>
  );
}
