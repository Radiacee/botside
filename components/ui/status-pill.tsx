import type { ReactElement } from 'react';
import { STATUS_LABELS } from '@/lib/report/labels';
import type { Status } from '@/lib/types';

// A glyph for each status, so that no status is told by colour alone.
const GLYPHS: Readonly<Record<Status, string>> = {
  pass: '✓',
  warn: '▲',
  fail: '✕',
  info: 'i',
  na: '–',
  unknown: '?',
};

/** A check's status: a glyph, hidden from assistive technology, and the word. */
export function StatusPill(props: { status: Status }): ReactElement {
  return (
    <span data-ui="pill" data-status={props.status}>
      <span data-part="glyph" aria-hidden="true">
        {GLYPHS[props.status]}
      </span>
      <span>{STATUS_LABELS[props.status]}</span>
    </span>
  );
}
