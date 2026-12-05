// The default export, not named imports: `dns.setServers()` replaces the default resolver and
// rebinds `getServers` on this object only, so a named import would keep reporting the old servers.
import dns from 'node:dns';

// With a shorter first wait, a slow answer is more likely than a lost one, so a retry does not help.
const MIN_RETRY_WAIT_MS = 100;

export interface ResolveOptions {
  /** The request's timeout; the c-ares settings derive from it and the number of servers. */
  timeoutMs: number;
  /** Aborting it, at the request's deadline or by its caller, cancels the outstanding queries. */
  signal?: AbortSignal;
  /** `ip` or `ip:port`. Default: `dns.getServers()`, the servers guarded-fetch's connect-time check queries too. */
  servers?: readonly string[];
}

/**
 * c-ares settings for one lookup within a request of `requestTimeoutMs`, over `serverCount` name
 * servers, each of which c-ares tries `tries` times. With `maxTimeout` equal to `timeout`, every
 * try waits exactly `timeout`; otherwise c-ares (1.34) waits at least 250 ms and doubles the wait
 * for each round of retries. Node notices a timed-out try on a timer with that period (at most
 * 1 s), so a try lasts at most twice the timeout. The timeout is 1/8 of the request time shared
 * among the servers, with one retry unless it is under 100 ms, so an unanswered lookup gives up
 * within half the request time, however many servers there are.
 */
export function resolverOptions(
  requestTimeoutMs: number,
  serverCount = 1,
): { timeout: number; tries: number; maxTimeout: number } {
  const timeout = Math.max(
    1,
    Math.floor(requestTimeoutMs / (8 * Math.max(1, serverCount))),
  );
  // Node 22 aborts the process on a maxTimeout above 2^31 - 1. It range-checks the timeout first,
  // so a maxTimeout equal to it never gets that far.
  return {
    timeout,
    tries: timeout >= MIN_RETRY_WAIT_MS ? 2 : 1,
    maxTimeout: timeout,
  };
}

/**
 * Every A and AAAA address of `host`, from a c-ares resolver of its own: the lookup never waits on
 * the libuv threadpool, and aborting `signal` cancels its queries. A name with only A or only AAAA
 * records resolves, and one query's failure does not discard the other's addresses. Rejects with
 * the DNS error when neither query finds an address, or with the signal's reason once it aborts.
 */
export async function resolveAddresses(
  host: string,
  options: ResolveOptions,
): Promise<string[]> {
  const { signal } = options;
  signal?.throwIfAborted();
  const servers = options.servers ?? dns.getServers();
  const resolver = new dns.promises.Resolver(
    resolverOptions(options.timeoutMs, servers.length),
  );
  if (servers.length > 0) resolver.setServers(servers);
  const cancel = () => resolver.cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const results = await Promise.allSettled([
      resolver.resolve4(host),
      resolver.resolve6(host),
    ]);
    signal?.throwIfAborted();
    const addresses = results.flatMap((result) =>
      result.status === 'fulfilled' ? result.value : [],
    );
    const failures = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason as Error] : [],
    );
    if (addresses.length > 0 || failures.length === 0) return addresses;
    throw failures[0];
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
