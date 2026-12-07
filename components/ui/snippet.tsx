import type { ReactElement } from 'react';
import type { Inline, SnippetView } from '@/lib/report/view-types';
import { CodeBlock } from './code-block';

/** One platform's version of a fix: code with its caveats, or numbered steps with their code blocks. */
export function SnippetBlock(props: {
  snippet: SnippetView;
  label: string;
}): ReactElement {
  const { snippet, label } = props;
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
          <h4 className="mb-2">Before you use this</h4>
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
