import { clip } from './audit/wording';

// The most of an error's message that is logged.
const MAX_MESSAGE_CHARS = 200;
const MAX_NAME_CHARS = 60;

/** A failure as it may be logged. */
export interface LoggedError {
  name: string;
  message: string; // empty for a thrown value that is not an Error
}

/**
 * `error` as it may be logged: its name and its message, on one line and at most 200
 * characters, with the query and fragment of every URL and every double-quoted excerpt
 * (where V8 quotes the text it failed to parse) left out, so neither a URL query nor page
 * content reaches the log. A thrown value that is not an Error is named by its type alone.
 */
export function describeError(error: unknown): LoggedError {
  if (!(error instanceof Error)) {
    return { name: `a thrown ${typeof error}`, message: '' };
  }
  return {
    name: clip(error.name, MAX_NAME_CHARS),
    message: clip(scrub(error.message), MAX_MESSAGE_CHARS),
  };
}

/** `error` as one loggable line of text: "TypeError: x is not a function". */
export function errorText(error: unknown): string {
  return textOf(describeError(error));
}

/**
 * Logs, server-side, one JSON line for a failure that Botside carried on from: the event,
 * `fields` such as the check that failed, and the error as `describeError` gives it.
 * Returns the error as `errorText` gives it.
 */
export function logFailure(
  event: string,
  error: unknown,
  fields: Readonly<Record<string, string>> = {},
): string {
  const described = describeError(error);
  console.error(
    JSON.stringify({
      event,
      ...fields,
      error: described.name,
      message: described.message,
    }),
  );
  return textOf(described);
}

function textOf({ name, message }: LoggedError): string {
  return message === '' ? name : `${name}: ${message}`;
}

function scrub(message: string): string {
  return message
    .replace(/\b(https?:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi, '$1')
    .replace(/"[^"]*"/g, '"…"');
}
