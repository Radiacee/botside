import type { ReactElement } from 'react';
import type { Inline, SnippetView } from '@/lib/report/view-types';
import { CodeBlock } from './code-block';

/**
 * One platform's version of a fix: code with its caveats, or numbered steps with their code
 * blocks. The caveat heading is an h4, for a snippet under an h3; `caveatLevel={5}` makes it
 * an h5, for a snippet under an h4 such as a fix card's title.
 */
export function SnippetBlock(props: {
  snippet: SnippetView;
  label: string;
  caveatLevel?: 4 | 5;
}): ReactElement {
  const { snippet, label } = props;
  const CaveatHeading = props.caveatLevel === 5 ? 'h5' : 'h4';
  return (
    <div
      data-ui="snippet"
      data-kind={snippet.kind}
      data-platform={snippet.platform}
      className="grid gap-4"
    >
      {snippet.kind === 'code' ? (
        <CodeBlock
          code={snippet.code}
          filename={snippet.filename}
          label={label}
        />
      ) : (
        <>
          <ol data-part="steps">
            {snippet.steps.map((step, index) => (
              <li key={index}>
                <span>
                  {step.map((part, partIndex) => (
                    <InlinePart key={partIndex} part={part} />
                  ))}
                </span>
              </li>
            ))}
          </ol>
          {snippet.blocks.map((block, index) => (
            <CodeBlock
              key={index}
              code={block}
              label={
                snippet.blocks.length === 1
                  ? label
                  : `${label}, block ${index + 1}`
              }
            />
          ))}
        </>
      )}
      {snippet.caveats.length === 0 ? null : (
        <div data-part="caveats">
          <CaveatHeading className="mb-2">Before you use this</CaveatHeading>
          <ul className="grid gap-1">
            {snippet.caveats.map((caveat, index) => (
              <li key={index}>{caveat}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function InlinePart(props: { part: Inline }): ReactElement {
  return props.part.kind === 'code' ? (
    <code>{props.part.text}</code>
  ) : (
    <>{props.part.text}</>
  );
}
