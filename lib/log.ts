import { clip } from './audit/wording';

// The most of an error's message that is logged.
const MAX_MESSAGE_CHARS = 200;
const MAX_NAME_CHARS = 60;

/** A failure as it may be logged. */
export interface LoggedError {
  name: string;
  message: string; // empty for a thrown value that is not an Error
}

// The description of an error whose name or message could not be read. Each caller gets a
// copy, so that none can change what the next one is given.
const UNDESCRIBABLE: Readonly<LoggedError> = Object.freeze({
  name: 'an error that could not be described',
  message: '',
});

/**
 * `error` as it may be logged: its name and its message, on one line and at most 200
 * characters, with the query and fragment of every URL and every double-quoted excerpt
 * (where V8 quotes the text it failed to parse) left out, so neither a URL query nor page
 * content reaches the log. A thrown value that is not an Error is named by its type alone.
 * A name that is not a string reads `Error`, and a message that is not a string reads as
 * empty. Never throws: an error whose name or message cannot be read at all (a throwing
 * getter, a proxy) is described as one that could not be described.
 */
export function describeError(error: unknown): LoggedError {
  try {
    if (!(error instanceof Error)) {
      return { name: `a thrown ${typeof error}`, message: '' };
    }
    const name: unknown = error.name;
    const message: unknown = error.message;
    return {
      name: clip(typeof name === 'string' ? name : 'Error', MAX_NAME_CHARS),
      message:
        typeof message === 'string'
          ? clip(scrub(message), MAX_MESSAGE_CHARS)
          : '',
    };
  } catch {
    return { ...UNDESCRIBABLE };
  }
}

/** `error` as one loggable line of text: "TypeError: x is not a function". */
export function errorText(error: unknown): string {
  return textOf(describeError(error));
}

/**
 * Logs, server-side, one JSON line for a failure that Botside carried on from: the event,
 * `fields` such as the check that failed, and the error as `describeError` gives it.
 * Returns the error as `errorText` gives it. Never throws, not even when the console does.
 */
export function logFailure(
  event: string,
  error: unknown,
  fields: Readonly<Record<string, string>> = {},
): string {
  const described = describeError(error);
  try {
    console.error(
      JSON.stringify({
        event,
        ...fields,
        error: described.name,
        message: described.message,
      }),
    );
  } catch {
    // A log line that cannot be written is lost; the caller carries on all the same.
  }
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
