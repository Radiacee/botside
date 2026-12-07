import type { ReactElement } from 'react';
import { CodeBlock } from '@/components/ui/code-block';
import type { ToolSpec } from '@/lib/agents/spec';
import type { HighlightedCode } from '@/lib/report/view-types';

/** One tool of the MCP endpoint: its name, its description, its input schema and what it returns. */
export function ToolDoc(props: {
  tool: ToolSpec;
  input: HighlightedCode;
  returns: string;
}): ReactElement {
  const { tool } = props;
  return (
    <article data-ui="tool-doc" data-tool={tool.name} className="grid gap-3">
      <h3>
        <code>{tool.name}</code>
      </h3>
      <p className="measure">{tool.description}</p>
      <p className="label-mono text-ink-2">Input</p>
      <CodeBlock code={props.input} label={`Input schema of ${tool.name}`} />
      <p className="label-mono text-ink-2">Returns</p>
      <p className="measure">{props.returns}</p>
    </article>
  );
}
