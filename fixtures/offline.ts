import { LIMITS } from '@/lib/config';
import { readBodyCapped } from '@/lib/fetch/read-body';
import { checkUrl, isSelfScan } from '@/lib/fetch/url-policy';
import type {
  FetchFail,
  FetchOk,
  SafeFetch,
  SafeFetchOptions,
} from '@/lib/types';
import { resolveFixture, type SiteDefinition } from './resolve';

/** A fixture site the offline fetch answers for: its public origin and its folder. */
export interface OfflineSite {
  publicOrigin: string;
  dir: string;
  definition: SiteDefinition;
}

type Outcome = Omit<FetchOk, 'ms'> | Omit<FetchFail, 'ms'>;

const DEFAULT_USER_AGENT = 'BotsideBot/1.0 (offline sample)';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
// The time a request is said to take: a fixed round trip plus a millisecond per KiB of body,
// so that every request that was sent takes a realistic, non-zero time that is the same on
// every run. A request that was never sent takes 0 ms, which is how the report tells a
// skipped request from a sent one (lib/report/view.ts, `notRequested` in lib/audit/facts.ts).
const ROUND_TRIP_MS = 120;
const BYTES_PER_MS = 1_024;
// The longest delay a Node timer takes; SafeFetch falls back to its default beyond it.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * A `SafeFetch` that answers from the fixture folders, through the resolver the fixture
 * server uses, and opens no socket: the sample reports are built with it, at build time and
 * offline. Per call: the URL policy and the self-scan test as SafeFetch has them, then an
 * origin that is not one of `sites` is `dns`, then the site's answer. A delayed response is
 * not waited for, but its delay counts in `ms`. As in SafeFetch, `timeoutMs` covers the whole
 * call, redirects included: once the modelled time reaches it the call is a `timeout` and
 * `ms` stops there, so a stalled response, or one delayed that long, takes exactly
 * `timeoutMs`. Redirects are followed by hand, each hop asked of `allowUrl`, at most
 * `LIMITS.maxRedirects`; a redirect's own body costs no time, because SafeFetch discards it
 * unread. Bodies are read and cut as SafeFetch reads them, and a body costs time only up to
 * `maxBytes`. It refuses nothing by content type: every file of the sample sites is text. A
 * request that was sent takes a modelled, non-zero `ms`; one that was never sent takes 0.
 * Never throws: a throw is a `network` failure.
 */
export function createOfflineFetch(
  sites: readonly OfflineSite[],
  options: { userAgent?: string } = {},
): SafeFetch {
  const byOrigin = new Map(
    sites.map((site) => [new URL(site.publicOrigin).origin, site]),
  );
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  return async (input, call = {}) => {
    let ms = 0;
    let outcome: Outcome;
    try {
      outcome = await follow(input, call, (taken) => {
        ms += taken;
      });
    } catch {
      outcome = { ok: false, code: 'network' };
    }
    return { ...outcome, ms };
  };

  async function follow(
    input: string,
    call: SafeFetchOptions,
    spend: (ms: number) => void,
  ): Promise<Outcome> {
    const maxBytes = usableLimit(call.maxBytes, LIMITS.maxHtmlBytes);
    const timeoutMs = usableLimit(
      call.timeoutMs,
      LIMITS.requestTimeoutMs,
      MAX_TIMEOUT_MS,
    );
    // Spends modelled time within the call's timeout; true once the timeout is reached.
    let spent = 0;
    const timedOut = (ms: number): boolean => {
      const taken = Math.min(ms, timeoutMs - spent);
      spent += taken;
      spend(taken);
      return spent >= timeoutMs;
    };
    const redirects: string[] = [];
    let target: string | URL = input;
    for (let hop = 0; ; hop++) {
      if (call.signal?.aborted) return { ok: false, code: 'timeout' };
      const verdict = checkUrl(target);
      if (!verdict.ok) return { ok: false, code: verdict.code };
      const { url } = verdict;
      if (hop > 0) redirects.push(verdict.normalized);
      if (isSelfScan(url, call.selfOrigins ?? [])) {
        return { ok: false, code: 'self-scan' };
      }
      if (hop > 0 && !allows(call.allowUrl, verdict.normalized)) {
        return {
          ok: false,
          code: 'robots-disallowed',
          url: verdict.normalized,
        };
      }
      const site = byOrigin.get(url.origin);
      if (site === undefined) return { ok: false, code: 'dns' };

      // From here on, the request was sent.
      if (timedOut(ROUND_TRIP_MS)) return { ok: false, code: 'timeout' };
      const response = await resolveFixture(site, {
        path: url.pathname,
        query: url.searchParams,
        headers: { 'user-agent': userAgent, accept: call.accept ?? '*/*' },
      });
      if (response.stallAfterHeaders) {
        timedOut(timeoutMs);
        return { ok: false, code: 'timeout' };
      }
      if (timedOut(response.delayMs ?? 0)) {
        return { ok: false, code: 'timeout' };
      }
      const location = REDIRECT_STATUSES.has(response.status)
        ? (response.headers.location ?? null)
        : null;
      if (location === null) {
        const body =
          response.body === undefined
            ? new Uint8Array(0)
            : toBytes(response.body);
        const readMs = Math.ceil(
          Math.min(body.byteLength, maxBytes) / BYTES_PER_MS,
        );
        if (timedOut(readMs)) return { ok: false, code: 'timeout' };
        const read = await readBodyCapped(
          new Response(body, { headers: response.headers }),
          maxBytes,
        );
        return {
          ok: true,
          finalUrl: verdict.normalized,
          status: response.status,
          headers: response.headers,
          body: read.text,
          bytes: read.bytes,
          truncated: read.truncated,
          redirects,
        };
      }
      if (hop === LIMITS.maxRedirects) {
        return {
          ok: false,
          code: 'too-many-redirects',
          status: response.status,
        };
      }
      const next = URL.parse(location, url);
      if (next === null) return { ok: false, code: 'invalid-url' };
      target = next;
    }
  }
}

// A copy on its own ArrayBuffer, which is what a Response body takes.
function toBytes(body: Buffer | string): Uint8Array<ArrayBuffer> {
  return typeof body === 'string'
    ? new TextEncoder().encode(body)
    : new Uint8Array(body);
}

// As SafeFetch has it: only a `true` answer allows a hop.
function allows(allowUrl: SafeFetchOptions['allowUrl'], url: string): boolean {
  if (allowUrl === undefined) return true;
  try {
    return allowUrl(url) === true;
  } catch {
    return false;
  }
}

// As SafeFetch has it: a limit that is not a finite number from 0 to `max` is the default.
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
