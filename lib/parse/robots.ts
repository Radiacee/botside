import type {
  FetchErrorCode,
  FetchResult,
  RobotsFile,
  RobotsGroup,
  RobotsRule,
  RobotsState,
  RobotsVerdict,
} from '../types';
import { detectChallengePage } from '../detect/challenge';
import { looksLikeHtml } from './sniff';

// RFC 9309 §2.5: the parsing limit must be at least 500 KiB.
const MAX_PARSE_BYTES = 512 * 1024;

// Fetch failures that leave no usable robots.txt, rather than an unreachable one: a
// redirect chain that never resolves (RFC 9309 §2.3.1.2), and a body that cannot be read
// as text.
const ABSENT_FAILURES: ReadonlySet<FetchErrorCode> = new Set<FetchErrorCode>([
  'too-many-redirects',
  'bad-content-type',
]);

const utf8 = new TextEncoder();

/** Parses robots.txt into its groups, in file order, and its Sitemap URLs (RFC 9309 §2.2). */
export function parseRobots(text: string): RobotsFile {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let group: RobotsGroup | null = null;
  const lines = firstBytes(text, MAX_PARSE_BYTES)
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/);
  for (const line of lines) {
    const record = line.split('#', 1)[0];
    const colon = record.indexOf(':');
    if (colon < 0) continue;
    const key = record.slice(0, colon).trim().toLowerCase();
    const value = record.slice(colon + 1).trim();
    switch (key) {
      case 'user-agent': {
        // Only a rule ends the user-agent lines of a group: blank lines and other
        // records do not (§2.2.1, §2.2.4).
        if (!group || group.rules.length > 0) {
          group = { userAgents: [], rules: [], contentSignals: {} };
          groups.push(group);
        }
        const token = productToken(value);
        if (token) group.userAgents.push(token);
        break;
      }
      case 'allow':
      case 'disallow':
        // A rule outside any group applies to no one (§2.2.2).
        group?.rules.push({ type: key, path: value });
        break;
      case 'sitemap':
        if (value) sitemaps.push(value);
        break;
      case 'content-signal':
        if (group) addContentSignals(group.contentSignals, value);
        break;
      // Crawl-delay and every other record are ignored.
    }
  }
  return { groups, sitemaps };
}

/**
 * Whether robots.txt lets the crawler named `userAgentToken` fetch `pathAndQuery`
 * (RFC 9309 §2.2). Without a file, or without a group for the crawler, everything is
 * allowed. `group` is the matched user-agent token as written in the file; `rule` is the
 * pattern of the deciding rule.
 */
export function isAllowed(
  file: RobotsFile | null,
  userAgentToken: string,
  pathAndQuery: string,
): RobotsVerdict {
  const match = file ? groupsFor(file, userAgentToken) : null;
  if (!match) return { allowed: true, group: null, rule: null };
  const path = canonical(pathAndQuery);
  // The /robots.txt URI is implicitly allowed (§2.2.2).
  if (path === '/robots.txt') {
    return { allowed: true, group: match.agent, rule: null };
  }
  let best: { rule: RobotsRule; length: number } | null = null;
  for (const { rules } of match.groups) {
    for (const rule of rules) {
      // An empty pattern matches nothing, so `Disallow:` allows everything.
      if (!rule.path) continue;
      const pattern = patternOf(rule);
      if (!matches(pattern, path)) continue;
      // The longest match wins; at equal length, allow beats disallow.
      if (
        !best ||
        pattern.length > best.length ||
        (pattern.length === best.length &&
          rule.type === 'allow' &&
          best.rule.type === 'disallow')
      ) {
        best = { rule, length: pattern.length };
      }
    }
  }
  if (!best) return { allowed: true, group: match.agent, rule: null };
  return {
    allowed: best.rule.type === 'allow',
    group: match.agent,
    rule: best.rule.path,
  };
}

/**
 * What a robots.txt fetch says about the file (RFC 9309 §2.3.1). A 2xx body is parsed,
 * unless it is an HTML page; a truncated body loses its last line, which may stop in the
 * middle of a rule. A 4xx, a redirect left unfollowed or never resolved, or a body that
 * cannot be read as text means there is no usable file. A 429, a 5xx or any other failed
 * fetch makes the file unreachable, and crawlers must then assume that everything is
 * disallowed. So does a bot challenge page served instead of the file, known by a service's
 * challenge header or a challenge title, whatever its status: the file could not be read,
 * which is not the same as having none. A script marker alone does not count: services
 * inject those into a site's own error pages too.
 */
export function robotsFromFetch(result: FetchResult | null): {
  state: RobotsState;
  file: RobotsFile | null;
} {
  if (!result) return { state: 'unreachable', file: null };
  if (!result.ok) {
    const state = ABSENT_FAILURES.has(result.code) ? 'absent' : 'unreachable';
    return { state, file: null };
  }
  if (detectChallengePage(result).challenged) {
    return { state: 'unreachable', file: null };
  }
  const { status, body, truncated } = result;
  if (status >= 200 && status < 300) {
    // A catch-all route serves an HTML page at /robots.txt. Judged by the body alone:
    // real robots.txt files are often served as text/html, and crawlers obey them.
    if (looksLikeHtml(body)) return { state: 'absent', file: null };
    return {
      state: 'ok',
      file: parseRobots(truncated ? withoutLastLine(body) : body),
    };
  }
  // Major crawlers treat 429 Too Many Requests as a server error.
  if (status >= 300 && status < 500 && status !== 429) {
    return { state: 'absent', file: null };
  }
  return { state: 'unreachable', file: null };
}

/** The Content-Signal preferences for a crawler, from the groups it obeys. */
export function contentSignalsFor(
  file: RobotsFile | null,
  userAgentToken: string,
): Record<string, string> {
  const signals: Record<string, string> = {};
  const match = file ? groupsFor(file, userAgentToken) : null;
  for (const group of match?.groups ?? []) {
    Object.assign(signals, group.contentSignals);
  }
  return signals;
}

/* parsing */

/** The longest start of `text` that fits in `limit` bytes of UTF-8, without splitting a character. */
function firstBytes(text: string, limit: number): string {
  // A UTF-16 code unit takes at most 3 bytes in UTF-8, so most texts need no measuring.
  if (text.length * 3 <= limit) return text;
  const bytes = utf8.encode(text);
  if (bytes.length <= limit) return text;
  let end = limit;
  // Step back over continuation bytes (10xxxxxx) to the first byte of a character.
  while ((bytes[end] & 0xc0) === 0x80) end--;
  return new TextDecoder().decode(bytes.subarray(0, end));
}

/** `text` up to and including its last line break, so without its last line. */
function withoutLastLine(text: string): string {
  const lastBreak = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'));
  return text.slice(0, lastBreak + 1);
}

/**
 * The product token a user-agent line names (§2.2.1): `*`, or the leading run of
 * letters, `_` and `-`, so `Googlebot/2.1` names Googlebot.
 */
function productToken(value: string): string | null {
  if (/^\*(?:\s|$)/.test(value)) return '*';
  const match = /^[A-Za-z_-]+/.exec(value);
  return match ? match[0] : null;
}

/** Adds the `key=value` pairs of a Content-Signal line: keys lower-cased, values as written. */
function addContentSignals(
  signals: Record<string, string>,
  value: string,
): void {
  for (const pair of value.split(',')) {
    const equals = pair.indexOf('=');
    if (equals < 0) continue;
    const key = pair.slice(0, equals).trim().toLowerCase();
    const signal = pair.slice(equals + 1).trim();
    if (key && signal) signals[key] = signal;
  }
}

/* matching */

/**
 * The groups a crawler obeys (§2.2.1): every group that names its token, matched
 * case-insensitively as a whole token, else every `*` group. `agent` is the token as the
 * first of those groups writes it.
 */
function groupsFor(
  file: RobotsFile,
  userAgentToken: string,
): { agent: string; groups: RobotsGroup[] } | null {
  for (const wanted of [userAgentToken.toLowerCase(), '*']) {
    let agent: string | null = null;
    const groups: RobotsGroup[] = [];
    for (const group of file.groups) {
      const named = group.userAgents.find(
        (token) => token.toLowerCase() === wanted,
      );
      if (named === undefined) continue;
      if (agent === null) agent = named;
      groups.push(group);
    }
    if (agent !== null) return { agent, groups };
  }
  return null;
}

// RFC 3986 unreserved characters: escaping one of them does not change the URI.
const UNRESERVED = /^[A-Za-z0-9._~-]$/;
// A percent escape, or a character that is neither unreserved nor reserved. `*` and `$`
// count as the latter: rules use them as operators, so the octets themselves are always
// written escaped.
const NOT_CANONICAL = /%([0-9A-Fa-f]{2})|[^A-Za-z0-9._~:/?#[\]@!&'()+,;=-]/gu;

/**
 * One spelling of a path, or of a rule between its wildcards, so that percent-encoded and
 * literal forms of an octet compare equal (§2.2.2, §2.2.3). Escapes of unreserved
 * characters are decoded and other escapes upper-cased; any other character outside the
 * unreserved and reserved sets (non-ASCII, a space, a lone `%`, and `*` and `$`) is
 * percent-encoded as UTF-8. Reserved characters stay as written, so `%2F` is not `/`.
 */
function canonical(text: string): string {
  return text.replace(NOT_CANONICAL, (char, hex: string | undefined) => {
    if (hex === undefined) return percentEncode(char);
    const decoded = String.fromCharCode(parseInt(hex, 16));
    return UNRESERVED.test(decoded) ? decoded : `%${hex.toUpperCase()}`;
  });
}

function percentEncode(char: string): string {
  let escaped = '';
  for (const byte of utf8.encode(char)) {
    escaped += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return escaped;
}

interface Pattern {
  parts: string[]; // the canonical text between `*` wildcards
  anchored: boolean; // a trailing `$` ties the last part to the end of the path
  length: number; // in octets, to find the most specific match
}

// Each rule's pattern, compiled the first time the rule is matched: an audit asks about one
// file some fifty times, and a hostile file can hold rules that take long to compile.
const patterns = new WeakMap<RobotsRule, Pattern>();

function patternOf(rule: RobotsRule): Pattern {
  let pattern = patterns.get(rule);
  if (pattern === undefined) {
    pattern = compile(rule.path);
    patterns.set(rule, pattern);
  }
  return pattern;
}

function compile(rulePath: string): Pattern {
  const anchored = rulePath.endsWith('$');
  const parts = (anchored ? rulePath.slice(0, -1) : rulePath)
    .split('*')
    .map(canonical);
  return {
    parts,
    anchored,
    length: parts.join('*').length + (anchored ? 1 : 0),
  };
}

/** Whether a rule matches a canonical path, starting at its first octet (§2.2.2). */
function matches({ parts, anchored }: Pattern, path: string): boolean {
  if (!path.startsWith(parts[0])) return false;
  if (parts.length === 1) return !anchored || path.length === parts[0].length;
  // Each part must follow the one before it. Taking the earliest place for each leaves
  // the most room for the rest, so no backtracking is needed.
  let from = parts[0].length;
  for (const part of parts.slice(1, -1)) {
    const at = path.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  const last = parts[parts.length - 1];
  return anchored
    ? path.endsWith(last) && path.length - last.length >= from
    : path.indexOf(last, from) >= 0;
}
