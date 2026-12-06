import { isAllowed } from '../parse/robots';
import { BOT_TOKEN } from '../site';
import type { FetchFail, RobotsFile, RobotsState, SafeFetch } from '../types';

// The origins whose URLs robots.txt can judge. The checks use the same rule, so its one copy
// lives in facts.ts; it is re-exported here so that the whole gate comes from one module.
export { judgeableOrigins } from './facts';

// The longest delay a timer can hold, about 24.8 days.
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * `fetch` as the SafeFetch contract has it, never throwing: a throw or a rejection becomes a
 * network failure, so one broken call cannot fail its caller.
 */
export function neverThrowing(fetch: SafeFetch): SafeFetch {
  return async (url, options) => {
    const started = Date.now();
    try {
      return await fetch(url, options);
    } catch {
      return { ok: false, code: 'network', ms: Date.now() - started };
    }
  };
}

/**
 * `fetch` held to a deadline, which every call gets as its signal. A fetch the deadline cut
 * short ends as `budget-exceeded`: Botside ran out of time, not the site.
 */
export function withinDeadline(
  fetch: SafeFetch,
  deadline: AbortSignal,
): SafeFetch {
  return async (url, options) => {
    const result = await fetch(url, { ...options, signal: deadline });
    return !result.ok && result.code === 'timeout' && deadline.aborted
      ? { ...result, code: 'budget-exceeded' }
      : result;
  };
}

/**
 * A signal that aborts `ms` from now. A fractional budget is rounded up and a negative one
 * aborts at once; one that is not finite, or longer than a timer can hold, sets no deadline
 * in practice. AbortSignal.timeout throws for all of these as they are.
 */
export function deadlineAfter(ms: number): AbortSignal {
  const delay = Number.isFinite(ms)
    ? Math.min(Math.max(Math.ceil(ms), 0), MAX_TIMER_MS)
    : MAX_TIMER_MS;
  return AbortSignal.timeout(delay);
}

/**
 * Whether robots.txt lets BotsideBot fetch a URL. On a judgeable origin (`judgeable`, as
 * `judgeableOrigins` gives them) it decides by path and query, by BotsideBot's own group,
 * else `*` (RFC 9309): without a robots.txt everything is allowed there, and an unreachable
 * one disallows everything there. A URL on any other origin is not its to judge, so it is
 * allowed.
 */
export function robotsGate(
  { state, file }: { state: RobotsState; file: RobotsFile | null },
  judgeable: readonly string[],
): (url: string) => boolean {
  return (url: string): boolean => {
    const target = URL.parse(url);
    // A URL that does not parse is left to the fetch, which refuses it as `invalid-url`.
    if (target === null || !judgeable.includes(target.origin)) return true;
    return (
      state !== 'unreachable' &&
      isAllowed(file, BOT_TOKEN, `${target.pathname}${target.search}`).allowed
    );
  };
}

/**
 * A fetch that robots.txt disallows, naming the URL it disallowed: never sent (`ms` 0), or,
 * when a fetch that did not ask about its hops ended there, not read.
 */
export function disallowed(url: string, ms = 0): FetchFail {
  return { ok: false, code: 'robots-disallowed', url, ms };
}

/**
 * Runs tasks with at most `max` in flight; the others wait in the order they came. A
 * finishing task hands its slot straight to the next one, so none can jump the queue.
 */
export function concurrencyLimit(
  max: number,
): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
