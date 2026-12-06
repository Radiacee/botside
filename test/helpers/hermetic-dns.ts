import { vi } from 'vitest';

// Vitest setup file (vitest.config.mts `setupFiles`): it runs before every test file, so no
// test can reach the system resolver by accident. SafeFetch's default lookup finds no
// address for any host, which fails the fetch as `dns` before guarded-fetch's own
// connect-time lookup could run; hosts in a fixture server's host map need no lookup at
// all. A test that needs addresses injects its own `lookup`, and the DNS module's own
// tests opt out with `vi.unmock`. The mock is a `vi.fn`, so tests can assert on the hosts
// that were looked up.
vi.mock('@/lib/fetch/dns-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/fetch/dns-lookup')>()),
  resolveAddresses: vi.fn(async (): Promise<string[]> => []),
}));
