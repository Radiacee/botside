import type { ReactElement } from 'react';
import { EVIDENCE_LABELS } from '@/lib/report/labels';
import type { EvidenceLevel } from '@/lib/types';

/** An evidence stamp: the level word in a lab-report stamp, and its scope beside it. */
export function Stamp(props: {
  level: EvidenceLevel;
  scope?: string;
}): ReactElement {
  return (
    <span data-ui="stamp" data-level={props.level}>
      <span data-part="level">{EVIDENCE_LABELS[props.level]}</span>
      {props.scope === undefined ? null : (
        <span data-part="scope">{props.scope}</span>
      )}
    </span>
  );
}
