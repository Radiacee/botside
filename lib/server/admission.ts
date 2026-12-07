import { sha256Hex } from '../cache/report-cache';
import { RATE } from '../config';
import { isSelfScan, normalizeInput } from '../fetch/url-policy';
import { logFailure } from '../log';
import { BOT_TOKEN, selfOrigins } from '../site';
import type { Runtime } from './runtime';

/** Who asks for a scan, as the request's headers tell. */
export interface Caller {
  ip: string; // first x-forwarded-for entry, else x-real-ip, else 'unknown'
  host: string | null; // the host the request came in on: lower case, no port
  userAgent: string; // '' when absent
  fetchSite: string | null; // Sec-Fetch-Site
  fetchMode: string | null; // Sec-Fetch-Mode
  prefetch: boolean; // Sec-Purpose or Purpose names a prefetch
  referred: boolean; // a non-empty Referer was sent
}

/** Why a scan is refused. Only `internal` is Botside's failure rather than the request's. */
export type Refusal =
  | { code: 'invalid-url' | 'blocked-url'; reason: string }
  | { code: 'self-scan'; reason: 'own-pages' | 'own-bot' }
  | {
      code: 'rate-limited';
      scope: 'client' | 'site';
      retryAfterSeconds: number;
    }
  | { code: 'busy'; retryAfterSeconds: number }
  | { code: 'internal' };

export type Target =
  { ok: true; url: string; parsed: URL } | { ok: false; refusal: Refusal };

export type Slot =
  { ok: true; release(): void } | { ok: false; refusal: Refusal };

/** How long a client is asked to wait when every audit slot of this instance is taken. */
export const BUSY_RETRY_AFTER_SECONDS = 5;

const PREFETCH = /(?:^|[\s;,])prefetch(?:$|[\s;,])/i;

/**
 * The caller of a request: a `Headers`, or what `next/headers` gives. The host is the
 * request URL's when one is given (a route handler's `request.url`), else `x-forwarded-host`'s
 * (which `next start` sets to the `Host` value), else `Host`'s.
 */
export function callerFrom(
  headers: { get(name: string): string | null },
  requestUrl?: string,
): Caller {
  const forwarded = headers.get('x-forwarded-for')?.split(',', 1)[0].trim();
  const purpose = `${headers.get('sec-purpose') ?? ''},${headers.get('purpose') ?? ''}`;
  return {
    ip: forwarded || headers.get('x-real-ip')?.trim() || 'unknown',
    host:
      hostOf(requestUrl) ??
      hostOf(headerHost(headers.get('x-forwarded-host'))) ??
      hostOf(headerHost(headers.get('host'))),
    userAgent: headers.get('user-agent') ?? '',
    fetchSite: headers.get('sec-fetch-site'),
    fetchMode: headers.get('sec-fetch-mode'),
    prefetch: PREFETCH.test(purpose),
    referred: (headers.get('referer') ?? '') !== '',
  };
}

/**
 * Whether a browser says the request came from another site: `Sec-Fetch-Site` is there and is
 * neither `same-origin` nor `none` (a user's own action). Other clients send no such header.
 */
export function isCrossSite(caller: Caller): boolean {
  return (
    caller.fetchSite !== null &&
    caller.fetchSite !== 'same-origin' &&
    caller.fetchSite !== 'none'
  );
}

/**
 * Whether the request is the user's own navigation: a same-origin link or form (which, under
 * this app's Referrer-Policy, always carries a Referer), or the reload of a page reached that
 * way (a reload re-sends the original Referer), and not a prefetch. A typed, bookmarked or
 * shared address sends no Referer, also when the router's history.replaceState makes its
 * reload `same-origin` (fact V4, as amended). Only such a GET may start a scan.
 */
export function isOwnNavigation(caller: Caller): boolean {
  return (
    caller.fetchSite === 'same-origin' &&
    caller.fetchMode === 'navigate' &&
    !caller.prefetch &&
    caller.referred
  );
}

/** Botside's own origins for this request: the environment's, then the host it came in on. */
export function ownOrigins(
  caller: Caller,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const origins = selfOrigins(env);
  return caller.host === null
    ? origins
    : [...origins, `https://${caller.host}`];
}

/**
 * The URL a caller asks to scan, normalised, or why it may not be scanned, checked in this
 * order: the URL policy, Botside's own report pages and API (on every origin of
 * `ownOrigins`), and a request from Botside's own bot.
 */
export function resolveTarget(
  rawUrl: string,
  caller: Caller,
  env: Record<string, string | undefined> = process.env,
): Target {
  const verdict = normalizeInput(rawUrl);
  if (!verdict.ok) {
    return {
      ok: false,
      refusal: { code: verdict.code, reason: verdict.reason },
    };
  }
  if (isSelfScan(verdict.url, ownOrigins(caller, env))) {
    return { ok: false, refusal: { code: 'self-scan', reason: 'own-pages' } };
  }
  if (caller.userAgent.includes(BOT_TOKEN)) {
    return { ok: false, refusal: { code: 'self-scan', reason: 'own-bot' } };
  }
  return { ok: true, url: verdict.normalized, parsed: verdict.url };
}

/**
 * A place for one scan, counted against the per-client and the per-site limits: a full gate
 * is refused (`busy`) before anything is counted, and so is an address that holds
 * `RATE.perIpConcurrency` places already (a client rate limit, with `BUSY_RETRY_AFTER_SECONDS`
 * to wait), so a refused scan uses no budget; a client over its limit is not counted against
 * the site. The gate knows an address only as the hash the limiter stores (`sha256Hex` of
 * `ip:<address>`), and only while it holds a place; callers without a forwarded address share
 * one. A scan that loses its place to another while its limits are counted is refused all the
 * same, as `busy` when the gate is full and else as the address's limit, and its scans count.
 * `release` gives the place back; calling it again does nothing. Never rejects: a failure is
 * logged (`slot-failed`) and refused as `internal`.
 */
export async function takeSlot(
  runtime: Pick<Runtime, 'limiter' | 'gate'>,
  caller: Caller,
  hostname: string,
): Promise<Slot> {
  try {
    if (runtime.gate.isFull()) return busy();
    const key = sha256Hex(`ip:${caller.ip}`);
    if (runtime.gate.holds(key) >= RATE.perIpConcurrency) {
      return rateLimited('client', BUSY_RETRY_AFTER_SECONDS);
    }
    const perClient = await runtime.limiter.hit(
      `ip:${caller.ip}`,
      RATE.perIpScans,
      RATE.windowMs,
    );
    if (!perClient.allowed) {
      return rateLimited('client', perClient.retryAfterSeconds);
    }
    const perSite = await runtime.limiter.hit(
      `host:${hostname}`,
      RATE.perHostScans,
      RATE.windowMs,
    );
    if (!perSite.allowed) return rateLimited('site', perSite.retryAfterSeconds);
    const release = runtime.gate.tryEnter(key);
    if (release === null) {
      return runtime.gate.isFull()
        ? busy()
        : rateLimited('client', BUSY_RETRY_AFTER_SECONDS);
    }
    let released = false;
    return {
      ok: true,
      release() {
        if (released) return;
        released = true;
        release();
      },
    };
  } catch (error) {
    logFailure('slot-failed', error);
    return { ok: false, refusal: { code: 'internal' } };
  }
}

/**
 * The whole seconds left of `RATE.rescanCooldownMs` since the scan of `fetchedAt`, at `now`:
 * 0 once it is over, and for a time that cannot be read.
 */
export function rescanWaitSeconds(fetchedAt: string, now: number): number {
  const scannedAt = Date.parse(fetchedAt);
  if (Number.isNaN(scannedAt)) return 0;
  const left = RATE.rescanCooldownMs - Math.max(0, now - scannedAt);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

function busy(): Slot {
  return {
    ok: false,
    refusal: { code: 'busy', retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS },
  };
}

function rateLimited(
  scope: 'client' | 'site',
  retryAfterSeconds: number,
): Slot {
  return {
    ok: false,
    refusal: { code: 'rate-limited', scope, retryAfterSeconds },
  };
}

/** A Host-style header value (`host[:port]`, perhaps a list) as a URL to read the host from. */
function headerHost(value: string | null): string | undefined {
  const first = value?.split(',', 1)[0].trim();
  return first ? `http://${first}` : undefined;
}

/** The host name of `url`, in lower case and without its port; null when there is none. */
function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  return URL.parse(url)?.hostname || null;
}
