import type { ReactElement, ReactNode } from 'react';

type Variant = 'primary' | 'secondary';

/** A link that looks like a button: a plain `<a>`, so it may lead into `/report?…` (U1). */
export function ButtonLink(props: {
  href: string;
  variant?: Variant;
  children: ReactNode;
}): ReactElement {
  return (
    <a
      data-ui="button"
      data-variant={props.variant ?? 'primary'}
      href={props.href}
      rel={props.href.startsWith('https:') ? 'noopener' : undefined}
    >
      {props.children}
    </a>
  );
}

/** A form's submit button. */
export function SubmitButton(props: {
  variant?: Variant;
  children: ReactNode;
}): ReactElement {
  return (
    <button
      data-ui="button"
      data-variant={props.variant ?? 'primary'}
      type="submit"
    >
      {props.children}
    </button>
  );
}
