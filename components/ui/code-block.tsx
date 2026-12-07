import type { ReactElement } from 'react';
import type { HighlightedCode } from '@/lib/report/view-types';
import { CopyButton } from './copy-button';

/**
 * Highlighted code on the bot side, with its file name (or language) and a Copy button.
 * The one HTML door (U2): `code.html` is made by lib/highlight.ts from Botside-generated
 * code, which escapes it, and nothing else reaches dangerouslySetInnerHTML.
 */
export function CodeBlock(props: {
  code: HighlightedCode;
  filename?: string | null;
  label: string;
}): ReactElement {
  const name = props.filename ?? props.code.lang;
  return (
    <div
      data-ui="code-block"
      data-lang={props.code.lang}
      role="group"
      aria-label={props.label}
    >
      <div data-part="strip">
        <span data-part="name">{name}</span>
        <CopyButton label={`Copy: ${props.label}`} text={props.code.code} />
      </div>
      <div
        data-part="code"
        dangerouslySetInnerHTML={{ __html: props.code.html }}
      />
    </div>
  );
}
