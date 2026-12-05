import ipaddr from 'ipaddr.js';
import { LIMITS, TRACKING_PARAMS } from '../config';

export type UrlVerdict =
  | { ok: true; url: URL; normalized: string }
  | { ok: false; code: 'invalid-url' | 'blocked-url'; reason: string };

// A scheme such as `https:` or `javascript:`. A colon followed by a digit starts a port instead (`example.com:8080`).
const SCHEME = /^[a-z][a-z\d+.-]*:(?!\d)/i;
const LOCAL_SUFFIXES = ['.local', '.internal', '.localhost'];
const TRACKING = new Set<string>(TRACKING_PARAMS);
const SELF_PATH = /^\/(?:report|api)(?:\/|$)/;

/** Checks what a user typed: adds `https://` when it has no scheme, then applies {@link checkUrl}. */
export function normalizeInput(raw: string): UrlVerdict {
  const input = raw.trim();
  return checkUrl(SCHEME.test(input) ? input : `https://${input}`);
}

/**
 * The URL policy, applied before any DNS lookup to every URL about to be requested, redirect
 * hops included: http(s) only, default ports only, no credentials, and a host name that is
 * neither an IP address nor a local name. An accepted URL comes back normalised: no fragment,
 * no tracking parameters and no trailing dot on the host (the URL parser lower-cases the host).
 */
export function checkUrl(input: string | URL): UrlVerdict {
  if (typeof input === 'string' && input.length > LIMITS.maxUrlLength) {
    return invalid(`longer than ${LIMITS.maxUrlLength} characters`);
  }
  const url = URL.parse(input); // a copy, so a URL passed in is never modified
  if (url === null) return invalid('not a valid URL');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return invalid('only http and https URLs can be fetched');
  }
  if (url.username !== '' || url.password !== '') {
    return blocked('a URL with credentials is not allowed');
  }
  if (url.port !== '') return blocked('only the default port is allowed');
  const host = withoutTrailingDots(url.hostname);
  const refusal = hostRefusal(host);
  if (refusal !== null) return blocked(refusal);

  url.hostname = host;
  url.hash = '';
  stripTrackingParams(url);
  if (url.href.length > LIMITS.maxUrlLength) {
    return invalid(`longer than ${LIMITS.maxUrlLength} characters`);
  }
  return { ok: true, url, normalized: url.href };
}

/**
 * Whether `url` is Botside's own report page or API, on the host of one of its origins under
 * either scheme. Fetching those would make Botside scan itself.
 */
export function isSelfScan(url: URL, selfOrigins: readonly string[]): boolean {
  const host = withoutTrailingDots(url.hostname);
  const onSelfHost = selfOrigins.some((origin) => {
    const self = URL.parse(origin);
    return self !== null && withoutTrailingDots(self.hostname) === host;
  });
  return onSelfHost && SELF_PATH.test(comparablePath(url.pathname));
}

function hostRefusal(host: string): string | null {
  if (ipaddr.isValid(host.replace(/^\[(.*)\]$/, '$1'))) {
    return 'an IP address is not allowed as the host';
  }
  if (!host.includes('.')) return 'a single-label host name is not allowed';
  if (LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return 'a local host name is not allowed';
  }
  return null;
}

// Edits the raw query so the parameters that stay keep their exact spelling.
function stripTrackingParams(url: URL): void {
  const pairs = url.search.slice(1).split('&');
  const kept = pairs.filter((pair) => !TRACKING.has(paramName(pair)));
  if (kept.length < pairs.length) url.search = kept.join('&');
}

function paramName(pair: string): string {
  const name = pair.split('=', 1)[0].replaceAll('+', ' ');
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

// The URL parser already lower-cases http(s) host names.
function withoutTrailingDots(hostname: string): string {
  return hostname.replace(/\.+$/, '');
}

// Decoded, lower-cased and with repeated slashes collapsed, so encoded or doubled spellings of a path still match.
function comparablePath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // keep the raw path
  }
  return path.replace(/\/{2,}/g, '/').toLowerCase();
}

function invalid(reason: string): UrlVerdict {
  return { ok: false, code: 'invalid-url', reason };
}

function blocked(reason: string): UrlVerdict {
  return { ok: false, code: 'blocked-url', reason };
}
