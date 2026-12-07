import type { ReactElement, ReactNode } from 'react';

const CLASSES = {
  paper: 'mt-12 border-t-[1.5px] border-ink pt-5',
  strip: 'mt-12 border-t-[1.5px] border-ink bg-paper-2 px-4 pt-5 pb-6 md:px-6',
  roll: '-mt-px first:mt-0',
} as const;

/** One section of the report: a ruled top, an h2, and the section's content. */
export function ReportSection(props: {
  id: string;
  title: string;
  /** `strip`: on a paper-2 strip; `roll`: one of the check rolls, whose disclosure names it. */
  variant?: 'paper' | 'strip' | 'roll';
  children: ReactNode;
}): ReactElement {
  const headingId = `${props.id}-heading`;
  const variant = props.variant ?? 'paper';
  return (
    <section
      id={props.id}
      aria-labelledby={headingId}
      data-section={props.id}
      className={CLASSES[variant]}
    >
      <h2 id={headingId} className={variant === 'roll' ? 'sr-only' : 'mb-4'}>
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}
