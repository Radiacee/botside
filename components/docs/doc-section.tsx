import type { ReactElement, ReactNode } from 'react';

/** A titled section of a text page, ruled from the one before it, as the methodology has them. */
export function DocSection(props: {
  id: string;
  title: string;
  children: ReactNode;
}): ReactElement {
  const headingId = `${props.id}-title`;
  return (
    <section
      id={props.id}
      aria-labelledby={headingId}
      className="grid scroll-mt-6 gap-5 border-t-[1.5px] border-ink py-10 first-of-type:border-t-0 first-of-type:pt-0"
    >
      <h2 id={headingId}>{props.title}</h2>
      {props.children}
    </section>
  );
}

/** A plain bulleted list of sentences at reading width. */
export function DocList(props: { items: readonly ReactNode[] }): ReactElement {
  return (
    <ul className="measure grid list-disc gap-2 pl-5">
      {props.items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}
