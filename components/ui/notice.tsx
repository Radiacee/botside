import type { ReactElement, ReactNode } from 'react';

const LABELS = { info: 'Note', warn: 'Warning' } as const;

/** A ruled note on paper; `warn` is for a warning only. */
export function Notice(props: {
  tone?: 'info' | 'warn';
  children: ReactNode;
}): ReactElement {
  const tone = props.tone ?? 'info';
  return (
    <div data-ui="notice" data-tone={tone}>
      <span data-part="label">{LABELS[tone]}</span>
      <div className="min-w-0">{props.children}</div>
    </div>
  );
}
