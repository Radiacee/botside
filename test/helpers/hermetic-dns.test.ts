import dns from 'node:dns';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { resolveAddresses } from '@/lib/fetch/dns-lookup';
import { createSafeFetch } from '@/lib/fetch/safe-fetch';
import { botUserAgent } from '@/lib/site';
import { createFixtureFetch } from './fixture-fetch';

// Every way Node could ask a resolver for an address: c-ares queries, which SafeFetch's
// default lookup and guarded-fetch's connect-time lookup both make, and getaddrinfo. Each
// spy throws before anything is sent, and the tests expect none of them to be called.
const RESOLVER_METHODS = [
  'resolve',
  'resolve4',
  'resolve6',
  'resolveAny',
] as const;

let server: FixtureServer;
let spies: MockInstance[] = [];

function refuse(name: string) {
  return () => {
    throw new Error(`A test asked a real resolver (${name})`);
  };
}

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['selftest'] });
});
afterAll(() => server.close());

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

function spyOnResolvers(): void {
  spies = [
    ...RESOLVER_METHODS.map((method) =>
      vi
        .spyOn(dns.promises.Resolver.prototype, method)
        .mockImplementation(refuse(`dns.promises.Resolver#${method}`)),
    ),
    ...RESOLVER_METHODS.map((method) =>
      vi
        .spyOn(dns.Resolver.prototype, method)
        .mockImplementation(refuse(`dns.Resolver#${method}`)),
    ),
    vi.spyOn(dns, 'lookup').mockImplementation(refuse('dns.lookup')),
    vi
      .spyOn(dns.promises, 'lookup')
      .mockImplementation(refuse('dns.promises.lookup')),
  ];
}

describe('the test setup (vitest.config.mts setupFiles)', () => {
  it('fails a host the fixture map does not cover as dns, without asking any resolver', async () => {
    spyOnResolvers();
    const result = await createFixtureFetch(server)(
      'https://unmapped.example/',
    );

    expect(result).toMatchObject({ ok: false, code: 'dns' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(resolveAddresses).toHaveBeenCalledWith(
      'unmapped.example',
      expect.anything(),
    );
  });

  it('gives a SafeFetch built with the default lookup no address for any host', async () => {
    spyOnResolvers();
    const fetch = createSafeFetch({
      userAgent: botUserAgent('https://botside.example'),
      selfOrigins: ['https://botside.example'],
    });

    expect(await fetch('https://example.com/')).toMatchObject({
      ok: false,
      code: 'dns',
    });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('still reaches the mapped fixture sites', async () => {
    expect(
      await createFixtureFetch(server)('https://selftest.example/'),
    ).toMatchObject({ ok: true, status: 200 });
  });
});
