import type { ReactElement, ReactNode } from 'react';

/** A native disclosure: works without JavaScript, and prints open. */
export function Disclosure(props: {
  summary: ReactNode;
  open?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <details data-ui="disclosure" open={props.open === true ? true : undefined}>
      <summary>
        <span>{props.summary}</span>
        <span data-part="sign" aria-hidden="true" />
      </summary>
      <div data-part="content">{props.children}</div>
    </details>
  );
}
