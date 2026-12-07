'use client';

import type { ReactElement } from 'react';

/** Opens the browser's print dialog. Hidden when scripting is off (app/globals.css). */
export function PrintButton(props: { label: string }): ReactElement {
  return (
    <button data-ui="print" type="button" onClick={() => window.print()}>
      {props.label}
    </button>
  );
}
