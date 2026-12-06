import { createGuardedFetch, isGuardedFetchError } from 'guarded-fetch';
import ipaddr from 'ipaddr.js';
import { LIMITS } from '../config';
import type {
  FetchErrorCode,
  FetchFail,
  FetchOk,
  SafeFetch,
  SafeFetchOptions,
} from '../types';
import { resolveAddresses } from './dns-lookup';
import { readBodyCapped } from './read-body';
import { checkUrl, isSelfScan } from './url-policy';

export interface SafeFetchDeps {
  userAgent: string;
  selfOrigins: readonly string[];
  hostMap?: Record<string, string>; // public origin → http://127.0.0.1:<port>; tests and e2e only
  lookup?: (host: string) => Promise<string[]>; // default resolveAddresses: c-ares A and AAAA queries, cancelled with the request
  now?: () => number;
}

type Lookup = NonNullable<SafeFetchDeps['lookup']>;
type Outcome = Omit<FetchOk, 'ms'> | Omit<FetchFail, 'ms'>;
/** The options of one call, with their defaults. */
interface RequestOptions {
  accept: string;
  maxBytes: number;
  allowUrl: SafeFetchOptions['allowUrl'];
  selfOrigins: readonly string[]; // the fetch's own and the call's
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const TEXT_TYPES = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/xhtml+xml',
  'application/rss+xml',
  'application/atom+xml',
]);
// IANA allocates public IPv6 unicast only from 2000::/3; ipaddr.js calls some reserved space, such as ::/96, unicast.
const GLOBAL_UNICAST_V6 = ipaddr.parseCIDR('2000::/3');
const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);
// OpenSSL and Node TLS error codes, e.g. ERR_SSL_WRONG_VERSION_NUMBER, CERT_HAS_EXPIRED, UNABLE_TO_VERIFY_LEAF_SIGNATURE.
const TLS_CODE =
  /^(?:ERR_SSL_|ERR_TLS_|UNABLE_TO_)|CERT|^(?:EPROTO|HOSTNAME_MISMATCH|INVALID_CA)$/;
const FIXTURE_LOCAL = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/?$/;
// The longest delay a Node timer takes; a longer one fires at once.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * The only way Botside reaches the network. Each hop, redirects included: URL policy, then the
 * self-scan test (against the fetch's own `selfOrigins` and the call's), then, for a redirect
 * hop, the caller's `allowUrl` (robots.txt), then either the host map (mapped origins skip
 * DNS) or a DNS lookup whose every answer must be publicly routable (by default c-ares A and
 * AAAA queries, see `resolveAddresses`), then one GET through `guarded-fetch`, which re-checks
 * the address it connects to (mapped local origins are its trusted origins). Redirects are
 * followed by hand, at most `LIMITS.maxRedirects`, each resolved against the public URL.
 * `timeoutMs` covers the whole call, body included; a `timeoutMs` or `maxBytes` it cannot use
 * falls back to its default. The result describes everything in public space; the promise
 * never rejects.
 */
export function createSafeFetch(deps: SafeFetchDeps): SafeFetch {
  const hostMap = new Map(
    Object.entries(deps.hostMap ?? {}).map(([publicOrigin, local]) => [
      new URL(publicOrigin).origin,
      new URL(local).origin,
    ]),
  );
  const transport = createGuardedFetch({
    trustedOrigins: [...hostMap.values()],
    // Neither is asked for, and Node 22's zstd decoder is experimental: a response that uses one
    // anyway is aborted before it is decoded.
    blockedEncodings: ['br', 'zstd'],
  });
  const now = deps.now ?? Date.now;

  async function follow(
    input: string,
    options: RequestOptions,
    signal: AbortSignal,
    lookup: Lookup,
  ): Promise<Outcome> {
    const redirects: string[] = [];
    let target: string | URL = input;
    for (let hop = 0; ; hop++) {
      const verdict = checkUrl(target);
      if (!verdict.ok) return { ok: false, code: verdict.code };
      const { url } = verdict;
      if (hop > 0) redirects.push(verdict.normalized);
      if (isSelfScan(url, options.selfOrigins)) {
        return { ok: false, code: 'self-scan' };
      }
      // The caller vouched for the first URL; each redirect hop needs its own yes. A refusal
      // names the hop it refused.
      if (hop > 0 && !allows(options.allowUrl, verdict.normalized)) {
        return {
          ok: false,
          code: 'robots-disallowed',
          url: verdict.normalized,
        };
      }
      const local = hostMap.get(url.origin);
      if (local === undefined) {
        const refusal = await vetAddresses(url.hostname, lookup, signal);
        if (refusal !== null) return { ok: false, code: refusal };
      }

      const res = await transport(
        local === undefined ? url.href : `${local}${url.pathname}${url.search}`,
        {
          redirect: 'manual',
          signal,
          headers: {
            'user-agent': deps.userAgent,
            accept: options.accept,
          },
        },
      );
      const location = REDIRECT_STATUSES.has(res.status)
        ? res.headers.get('location')
        : null;
      if (location === null) {
        return readFinal(
          res,
          verdict.normalized,
          redirects,
          options.maxBytes,
          signal,
        );
      }
      discard(res);
      if (hop === LIMITS.maxRedirects) {
        return { ok: false, code: 'too-many-redirects', status: res.status };
      }
      const next = URL.parse(location, url);
      if (next === null) return { ok: false, code: 'invalid-url' };
      target = next;
    }
  }

  return async (url, options = {}) => {
    const started = now();
    const deadline = new AbortController();
    let signal = deadline.signal;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let outcome: Outcome;
    // Setting up is inside the try as well, so not even a bad option makes the call throw.
    try {
      const timeoutMs = usableLimit(
        options.timeoutMs,
        LIMITS.requestTimeoutMs,
        MAX_TIMEOUT_MS,
      );
      timer = setTimeout(() => deadline.abort(), timeoutMs);
      if (options.signal) {
        signal = AbortSignal.any([deadline.signal, options.signal]);
      }
      // The default lookup's queries share this request's deadline and are cancelled with it.
      const lookup =
        deps.lookup ??
        ((host: string) => resolveAddresses(host, { timeoutMs, signal }));
      const request = {
        accept: options.accept ?? '*/*',
        maxBytes: usableLimit(options.maxBytes, LIMITS.maxHtmlBytes),
        allowUrl: options.allowUrl,
        selfOrigins: [...deps.selfOrigins, ...(options.selfOrigins ?? [])],
      };
      outcome = await follow(url, request, signal, lookup);
    } catch (error) {
      // Either deadline, ours or the caller's, ends the fetch as a timeout.
      outcome = {
        ok: false,
        code: signal.aborted ? 'timeout' : errorCode(error),
      };
    } finally {
      clearTimeout(timer);
    }
    return { ...outcome, ms: now() - started };
  };
}

/**
 * Whether the caller's `allowUrl` lets a redirect hop be requested: without one, every hop may
 * be. Only a `true` answer allows it; a callback that throws or answers anything else does not.
 */
function allows(allowUrl: SafeFetchOptions['allowUrl'], url: string): boolean {
  if (allowUrl === undefined) return true;
  try {
    return allowUrl(url) === true;
  } catch {
    return false;
  }
}

/**
 * `value` when it is a finite number from 0 to `max`, else `fallback`, so an option such as NaN,
 * -1 or Infinity can neither lift a limit nor end the fetch at once.
 */
function usableLimit(
  value: number | undefined,
  fallback: number,
  max = Infinity,
): number {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
    ? value
    : fallback;
}

/**
 * The fixture host map from `BOTSIDE_FIXTURE_ORIGINS` (`https://a.example=http://127.0.0.1:4101,…`),
 * honoured only when `VERCEL` is unset. An entry counts only when its public side passes the URL
 * policy and its local side is exactly `http://127.0.0.1:<port>`.
 */
export function parseFixtureOrigins(
  env: Record<string, string | undefined>,
): Record<string, string> {
  if (env.VERCEL !== undefined) return {};
  const map: Record<string, string> = {};
  for (const entry of (env.BOTSIDE_FIXTURE_ORIGINS ?? '').split(',')) {
    const separator = entry.indexOf('=');
    if (separator === -1) continue;
    const verdict = checkUrl(entry.slice(0, separator).trim());
    const local = FIXTURE_LOCAL.exec(entry.slice(separator + 1).trim());
    const port = Number(local?.[1]);
    if (verdict.ok && port >= 1 && port <= 65_535) {
      map[verdict.url.origin] = `http://127.0.0.1:${port}`;
    }
  }
  return map;
}

async function vetAddresses(
  host: string,
  lookup: Lookup,
  signal: AbortSignal,
): Promise<'dns' | 'blocked-address' | null> {
  let addresses: string[];
  try {
    addresses = await untilAborted(lookup(host), signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return 'dns';
  }
  if (addresses.length === 0) return 'dns';
  return addresses.every(isPublicAddress) ? null : 'blocked-address';
}

// An injected lookup may ignore the signal, so stop waiting for it when the signal aborts.
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/**
 * Whether a DNS answer is publicly routable: `unicast` in ipaddr.js after unwrapping an
 * IPv4-mapped IPv6 address, and for IPv6 inside 2000::/3. Anything unparseable is not.
 */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let ip = ipaddr.parse(address);
  if (ip instanceof ipaddr.IPv6 && ip.isIPv4MappedAddress()) {
    ip = ip.toIPv4Address();
  }
  if (ip.range() !== 'unicast') return false;
  return ip instanceof ipaddr.IPv4 || ip.match(GLOBAL_UNICAST_V6);
}

async function readFinal(
  res: Response,
  finalUrl: string,
  redirects: string[],
  maxBytes: number,
  signal: AbortSignal,
): Promise<Outcome> {
  if (!isTextType(res.headers.get('content-type'))) {
    discard(res);
    return { ok: false, code: 'bad-content-type', status: res.status };
  }
  const body = await readBodyCapped(res, maxBytes, signal);
  return {
    ok: true,
    finalUrl,
    status: res.status,
    headers: headerRecord(res.headers),
    body: body.text,
    bytes: body.bytes,
    truncated: body.truncated,
    redirects,
  };
}

// A response without a content type is read as text too; only a declared non-text type is refused.
function isTextType(contentType: string | null): boolean {
  const essence = (contentType ?? '').split(';', 1)[0].trim().toLowerCase();
  return (
    essence === '' || essence.startsWith('text/') || TEXT_TYPES.has(essence)
  );
}

// Header names arrive lower-cased; repeated headers (set-cookie) are joined with ", ".
function headerRecord(headers: Headers): Record<string, string> {
  const joined = new Map<string, string>();
  headers.forEach((value, name) => {
    const previous = joined.get(name);
    joined.set(name, previous === undefined ? value : `${previous}, ${value}`);
  });
  return Object.fromEntries(joined);
}

// Cancels a body that will not be read, so its connection is released.
function discard(res: Response): void {
  res.body?.cancel().catch(() => {});
}

function errorCode(error: unknown): FetchErrorCode {
  // undici rejects with `TypeError: fetch failed` and puts the reason on `cause`.
  const reason =
    error instanceof TypeError && error.cause !== undefined
      ? error.cause
      : error;
  if (isGuardedFetchError(reason)) {
    // hostname_unsafe: the address checked at connect time was not public.
    // Anything else, such as a refused Brotli body, is a failed transfer.
    return reason.code === 'hostname_unsafe' ? 'blocked-address' : 'network';
  }
  const { code, syscall } = (reason ?? {}) as {
    code?: unknown;
    syscall?: unknown;
  };
  if (
    typeof syscall === 'string' &&
    (syscall.startsWith('query') || syscall === 'getaddrinfo')
  ) {
    return 'dns';
  }
  if (typeof code === 'string' && TIMEOUT_CODES.has(code)) return 'timeout';
  if (typeof code === 'string' && TLS_CODE.test(code)) return 'tls';
  return 'network';
}
