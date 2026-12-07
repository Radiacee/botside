import type { ReactElement } from 'react';
import type { FactState } from '@/lib/types';

const MARKS: Readonly<Record<FactState, string>> = {
  found: '✓',
  'jsonld-only': '◐',
  missing: '✕',
  unknown: '?',
};

/** One fact a bot reads from the page, as a small bot-side tag: a mark and words. */
export function FactChip(props: {
  label: string;
  state: FactState;
  stateLabel: string;
}): ReactElement {
  return (
    <span data-ui="chip" data-state={props.state}>
      <span data-part="mark" aria-hidden="true">
        {MARKS[props.state]}
      </span>
      <span data-part="label">{props.label}</span>
      <span data-part="state">{props.stateLabel}</span>
    </span>
  );
}
