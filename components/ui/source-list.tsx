import type { ReactElement } from 'react';
import type { SourceView } from '@/lib/report/view-types';

const FOOTNOTE =
  '† Known from a search summary of this page; it is being re-checked against the page itself.';

/**
 * The sources of a claim, each a link; a source known only from a search summary is marked †.
 * `label={false}` drops the list's own "Sources" label, where a heading already names it.
 */
export function SourceList(props: {
  sources: SourceView[];
  label?: boolean;
}): ReactElement | null {
  if (props.sources.length === 0) return null;
  const anySearch = props.sources.some((source) => source.searchLevel);
  return (
    <div data-ui="sources">
      {props.label === false ? null : (
        <p className="label-mono mb-1 text-ink-2">Sources</p>
      )}
      <ul>
        {props.sources.map((source) => (
          <li key={source.id}>
            <span data-part="publisher">{source.publisher}</span>{' '}
            <a href={source.url} rel="noopener">
              {source.title}
            </a>
            {source.searchLevel ? <span> †</span> : null}
          </li>
        ))}
      </ul>
      {anySearch ? <p data-part="footnote">{FOOTNOTE}</p> : null}
    </div>
  );
}
