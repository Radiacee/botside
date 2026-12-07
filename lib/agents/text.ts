import { safeJson } from '../fixes/escape';

/** What a tool handler returns, as the MCP SDK reads it. */
export interface ToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: true;
}

/**
 * A tool result's text: compact JSON on one line, in which `<`, `>`, `&`, U+2028 and U+2029
 * are `\u` escapes everywhere and `{` and `}` are escapes inside strings. So the text holds no
 * tag and no template expression a page wrote, while `JSON.parse` gives every string back.
 */
export function toolText(value: unknown): string {
  return safeJson(value, 0);
}

/** A result that gives the value as its structured content and as its text. */
export function toolResult(value: Record<string, unknown>): ToolResult {
  return {
    content: [{ type: 'text', text: toolText(value) }],
    structuredContent: value,
  };
}

/** A tool error: a code, a sentence and, for a limit, the seconds to wait. */
export function toolError(
  code: string,
  message: string,
  retryAfterSeconds: number | null = null,
): ToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: toolText({ error: { code, message, retryAfterSeconds } }),
      },
    ],
  };
}
