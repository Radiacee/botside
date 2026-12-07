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
 * `error` as it may be logged: its name (at most 60 characters) and its message (at most 200),
 * each on one line, without escape sequences and without control characters. In the message,
 * in this order: ANSI escape sequences are removed; every http(s) URL loses its credentials,
 * query and fragment; everything from the first double quote to the last (where V8 quotes the
 * text it failed to parse) becomes `"…"`, and with an odd number of double quotes everything
 * from the first one to the end; backtick-quoted text likewise, as `` `…` ``; the single-quoted
 * run after `token` or `identifier` becomes `'…'`; and every IPv4 address, bracketed IPv6
 * address and bare IPv6 address (one with `::` or at least seven colons, so a full address
 * with a port as well) becomes `<ip>`. So neither page content quoted in a message, nor a
 * URL's credentials or query, nor an address reaches the log. A thrown value that is not an
 * Error is named by its type alone. A name that is not a string reads `Error`, and a message
 * that is not a string reads as empty. Never throws: an error whose name or message cannot be
 * read at all (a throwing getter, a proxy) is described as one that could not be described.
 */
export function describeError(error: unknown): LoggedError {
  try {
    if (!(error instanceof Error)) {
      return { name: `a thrown ${typeof error}`, message: '' };
    }
    const name: unknown = error.name;
    const message: unknown = error.message;
    return {
      name: clip(
        withoutEscapes(typeof name === 'string' ? name : 'Error'),
        MAX_NAME_CHARS,
      ),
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

// ANSI escape sequences: CSI (`ESC [ … final`), OSC (`ESC ] … BEL` or `ESC ] … ESC \`) and
// the two-character ones (`ESC` and one more).
const ANSI =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-_])/g;
// Greedy, so that it backtracks to the last `@` of the authority: a password may hold one.
const URL_CREDENTIALS = /\b(https?:\/\/)[^\s/?#"'`<>]*@/gi;
const URL_QUERY = /\b(https?:\/\/[^\s?#"'`<>]*)[?#][^\s"'`<>]*/gi;
const QUOTED_TOKEN = /\b(token|identifier) '[^']*'/g;
const BRACKETED_IPV6 = /\[[0-9a-f]*:[0-9a-f:.%]*\]/gi;
const BARE_IPV6 =
  /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,8}(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]{0,4})(?![\w:.])/gi;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

function withoutEscapes(text: string): string {
  return text.replace(ANSI, '');
}

/** `text` with everything from the first `quote` to the last, or to the end when unpaired, as `quote…quote`. */
function maskQuoted(text: string, quote: string): string {
  const first = text.indexOf(quote);
  if (first === -1) return text;
  const count = text.split(quote).length - 1;
  const last = text.lastIndexOf(quote);
  const end = count % 2 === 0 ? last + 1 : text.length;
  return `${text.slice(0, first)}${quote}…${quote}${text.slice(end)}`;
}

function scrub(message: string): string {
  const masked = maskQuoted(
    maskQuoted(
      withoutEscapes(message)
        .replace(URL_CREDENTIALS, '$1')
        .replace(URL_QUERY, '$1'),
      '"',
    ),
    '`',
  );
  return masked
    .replace(QUOTED_TOKEN, "$1 '…'")
    .replace(BRACKETED_IPV6, '<ip>')
    .replace(BARE_IPV6, (run) =>
      run.includes('::') || run.split(':').length - 1 >= 7 ? '<ip>' : run,
    )
    .replace(IPV4, '<ip>');
}
