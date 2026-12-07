import type { ReactElement } from 'react';
import { SOURCES } from '@/lib/data/sources';
import type { SourceId } from '@/lib/ids';

/** An inline citation: one link per source, named by its publisher (U10). */
export function Cite(props: { ids: SourceId[] }): ReactElement {
  return (
    <span data-ui="cite">
      {props.ids.map((id) => {
        const source = SOURCES[id];
        return (
          <a
            key={id}
            href={source.url}
            rel="noopener"
            aria-label={`Source: ${source.publisher}, ${source.title}`}
          >
            {source.publisher}
          </a>
        );
      })}
    </span>
  );
}
