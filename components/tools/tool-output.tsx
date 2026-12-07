import { useId, type ReactElement } from 'react';
import { Cite } from '@/components/ui/cite';
import { SnippetBlock } from '@/components/ui/snippet';
import type { ToolResult } from '@/lib/tools/params';

/**
 * What a tool generated: the fix's title, effort and role, why it helps (both fixes the tools
 * use have a `why` that is true without a scan, fact V22) with the sources behind it (U10),
 * and the version for the chosen platform, or a sentence that there is none.
 */
export function ToolOutput(props: { result: ToolResult }): ReactElement {
  const { result } = props;
  const id = useId();
  return (
    <section
      data-ui="tool-output"
      aria-labelledby={id}
      className="mt-12 grid gap-4 border-t-[1.5px] border-ink pt-6"
    >
      <p className="label-mono text-ink-2">Generated</p>
      <h2 id={id}>{result.title}</h2>
      <p data-part="effort" className="label-mono text-ink-2">
        {result.effort} · {result.role}
      </p>
      <p data-part="why" className="measure">
        {result.why}
        {result.sourceIds.length > 0 ? (
          <>
            {' '}
            <Cite ids={[...result.sourceIds]} />
          </>
        ) : null}
      </p>
      <h3 className="mt-2">{result.platformName} version</h3>
      {result.snippet === null ? (
        <p data-part="no-version" className="text-ink-2">
          There is no {result.platformName} version.
        </p>
      ) : (
        <SnippetBlock
          snippet={result.snippet}
          label={`${result.platformName} version of ${result.title}`}
        />
      )}
    </section>
  );
}
