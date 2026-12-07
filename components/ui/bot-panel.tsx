import type { ReactElement, ReactNode } from 'react';

/**
 * The bot side of the glass: a near-black monospace panel with a header strip. The body
 * scrolls inside the panel on screen, so it is focusable and labelled. `motion` runs the
 * scanline sweep or the typewriter reveal once, unless the reader prefers reduced motion.
 */
export function BotPanel(props: {
  label: string;
  title: string;
  meta?: string[];
  motion?: 'scan' | 'type';
  children: ReactNode;
}): ReactElement {
  const meta = props.meta ?? [];
  return (
    <section
      data-ui="bot-panel"
      data-motion={props.motion}
      aria-label={props.label}
    >
      <div data-part="strip">
        <span data-part="title">{props.title}</span>
        {meta.length === 0 ? null : (
          <ul data-part="meta">
            {meta.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        )}
      </div>
      <div data-part="body" tabIndex={0} role="group" aria-label={props.label}>
        {props.children}
      </div>
    </section>
  );
}
