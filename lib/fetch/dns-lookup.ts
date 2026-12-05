// The default export, not named imports: `dns.setServers()` replaces the default resolver and
// rebinds `getServers` on this object only, so a named import would keep reporting the old servers.
import dns from 'node:dns';

// With a shorter first wait, a slow answer is more likely than a lost one, so a retry does not help.
const MIN_RETRY_WAIT_MS = 100;

export interface ResolveOptions {
  /** The request's timeout; the query timeout and try count derive from it. */
  timeoutMs: number;
  /** Aborting it, at the request's deadline or by its caller, cancels the outstanding queries. */
  signal?: AbortSignal;
  /** `ip` or `ip:port`. Default: `dns.getServers()`, the servers guarded-fetch's connect-time check queries too. */
  servers?: readonly string[];
}

/**
 * c-ares settings for one lookup within a request of `requestTimeoutMs`: the first try waits 1/8 of
 * it, with one retry unless that wait is under 100 ms. c-ares (1.34) doubles the wait for the retry,
 * and Node checks for timeouts on a timer with the first wait as its period (at most 1 s), so an
 * unanswered lookup gives up after 3 to 5 waits: about half the request time.
 */
export function resolverOptions(requestTimeoutMs: number): {
  timeout: number;
  tries: number;
} {
  const timeout = Math.max(1, Math.floor(requestTimeoutMs / 8));
  return { timeout, tries: timeout >= MIN_RETRY_WAIT_MS ? 2 : 1 };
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
  const resolver = new dns.promises.Resolver(
    resolverOptions(options.timeoutMs),
  );
  const servers = options.servers ?? dns.getServers();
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
