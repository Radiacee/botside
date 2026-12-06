import { createSocket, type Socket } from 'node:dgram';
import dns from 'node:dns';
import type { Resolver } from 'node:dns/promises';
import { setTimeout as delay } from 'node:timers/promises';
import ipaddr from 'ipaddr.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { resolveAddresses, resolverOptions } from './dns-lookup';
import { createSafeFetch } from './safe-fetch';

// The test setup (test/helpers/hermetic-dns.ts) replaces this module with one that finds no
// address. These tests need the real one; the guard below keeps its queries off real resolvers.
vi.unmock('@/lib/fetch/dns-lookup');

const UA =
  'Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)';
const A = 1;
const AAAA = 28;
const NOERROR = 0;
const SERVFAIL = 2;
const NXDOMAIN = 3;

/** What the fake server knows about one name. A type left out has no records; 'servfail' fails it. */
interface Zone {
  A?: string[] | 'servfail';
  AAAA?: string[] | 'servfail';
  silent?: boolean; // never answers
}
interface Question {
  name: string;
  type: number;
  end: number; // offset just past the question
}
interface FakeDns {
  server: string; // 127.0.0.1:<port>
  queries: { name: string; type: number }[];
}

const systemServers = dns.getServers();
const sockets: Socket[] = [];
/** `127.0.0.1:<port>` of each fake server the running test started: the only servers a query may go to. */
const fakeServers = new Set<string>();
/** The queries the guard below refused. */
const refused: string[] = [];

// The guard: no test may ever send a DNS packet to a real resolver. Every query, from
// `resolveAddresses` or from guarded-fetch's connect-time check (also a `dns.promises.Resolver`),
// must go to fake servers started by the running test. Any other query throws before c-ares can
// send it, and fails the test even when the code under test swallows the error. It stays in place
// between tests, so work a test leaves running is guarded too. The code asks only for A and AAAA
// records; `resolve` and `resolveAny` do not pass through `resolve4`, so they are guarded too.
const GUARDED = ['resolve', 'resolve4', 'resolve6', 'resolveAny'] as const;
type Query = (this: Resolver, ...args: unknown[]) => Promise<unknown>;
/** The guard installed on each method, so the check below can tell it is still in place. */
const guards = new Map<string, Query>();
beforeAll(() => {
  const { prototype } = dns.promises.Resolver;
  for (const method of GUARDED) {
    const query = prototype[method] as Query;
    const guard: Query = function (this: Resolver, ...args: unknown[]) {
      const servers = this.getServers();
      if (
        servers.length === 0 ||
        !servers.every((server) => fakeServers.has(server))
      ) {
        const refusal = `${method} ${String(args[0])} to ${servers.join(', ') || 'no server'}`;
        refused.push(refusal);
        throw new Error(`Refused a DNS query to a real resolver: ${refusal}`);
      }
      return query.apply(this, args);
    };
    guards.set(method, guard);
    vi.spyOn(prototype, method).mockImplementation(guard as never);
  }
});
afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  // Restoring or resetting mocks between tests, Vitest options, would remove the guard: stop.
  for (const method of GUARDED) {
    const current = dns.promises.Resolver.prototype[method];
    expect(
      vi.isMockFunction(current) &&
        current.getMockImplementation() === guards.get(method),
      `the DNS guard on ${method} is gone`,
    ).toBe(true);
  }
});

afterEach(() => {
  dns.setServers(systemServers);
  for (const socket of sockets.splice(0)) socket.close();
  fakeServers.clear();
  expect(refused.splice(0)).toEqual([]);
});

/** A DNS server on 127.0.0.1 (UDP, ephemeral port) that answers from `zones`; other names get NXDOMAIN. */
async function startDns(zones: Record<string, Zone>): Promise<FakeDns> {
  const socket = createSocket('udp4');
  const queries: FakeDns['queries'] = [];
  socket.on('message', (message, from) => {
    const question = readQuestion(message);
    queries.push({ name: question.name, type: question.type });
    const zone = zones[question.name];
    if (zone?.silent) return;
    socket.send(answer(message, question, zone), from.port, from.address);
  });
  await new Promise<void>((resolve) => socket.bind(0, '127.0.0.1', resolve));
  sockets.push(socket);
  const server = `127.0.0.1:${socket.address().port}`;
  fakeServers.add(server);
  return { server, queries };
}

// Early enough to come before any retry: with a 1,600 ms request the first try waits at least
// 200 ms. Timers fire in the order they fall due, so the abort comes first even on a busy machine.
const ABORT_AFTER_MS = 50;

/**
 * A signal that aborts with `reason` ABORT_AFTER_MS from now. Start it only once the fake server
 * is up and in use. `sinceAbort()` is the time since it fired (NaN before).
 */
function abortSoon(reason?: unknown) {
  const controller = new AbortController();
  let abortedAt = Number.NaN;
  setTimeout(() => {
    abortedAt = performance.now();
    controller.abort(reason);
  }, ABORT_AFTER_MS);
  return {
    signal: controller.signal,
    sinceAbort: () => performance.now() - abortedAt,
  };
}

function readQuestion(message: Buffer): Question {
  const labels: string[] = [];
  let offset = 12; // past the header
  while (message[offset] !== 0) {
    const length = message[offset];
    labels.push(message.toString('latin1', offset + 1, offset + 1 + length));
    offset += 1 + length;
  }
  // The root label is followed by the type and the class.
  return {
    name: labels.join('.').toLowerCase(),
    type: message.readUInt16BE(offset + 1),
    end: offset + 5,
  };
}

function answer(query: Buffer, question: Question, zone?: Zone): Buffer {
  const records =
    question.type === A ? zone?.A : question.type === AAAA ? zone?.AAAA : [];
  const rcode =
    zone === undefined ? NXDOMAIN : records === 'servfail' ? SERVFAIL : NOERROR;
  const addresses = Array.isArray(records) ? records : [];
  const header = Buffer.alloc(12);
  query.copy(header, 0, 0, 2); // the query's ID
  // A response with recursion available, recursion desired as asked, and the response code.
  header.writeUInt16BE(0x8080 | (query.readUInt16BE(2) & 0x0100) | rcode, 2);
  header.writeUInt16BE(1, 4); // one question
  header.writeUInt16BE(addresses.length, 6); // the answers
  const answers = addresses.map((address) => {
    const data = Buffer.from(ipaddr.parse(address).toByteArray());
    const record = Buffer.alloc(12);
    record.writeUInt16BE(0xc00c, 0); // the name, as a pointer to the question's
    record.writeUInt16BE(question.type, 2);
    record.writeUInt16BE(1, 4); // class IN
    record.writeUInt32BE(60, 6); // TTL
    record.writeUInt16BE(data.length, 10);
    return Buffer.concat([record, data]);
  });
  return Buffer.concat([header, query.subarray(12, question.end), ...answers]);
}

describe('resolverOptions', () => {
  it.each([
    [8_000, { timeout: 1_000, tries: 2, maxTimeout: 1_000 }],
    [1_600, { timeout: 200, tries: 2, maxTimeout: 200 }],
    [800, { timeout: 100, tries: 2, maxTimeout: 100 }],
    [799, { timeout: 99, tries: 1, maxTimeout: 99 }],
    [300, { timeout: 37, tries: 1, maxTimeout: 37 }],
    [1, { timeout: 1, tries: 1, maxTimeout: 1 }],
  ])(
    'a request timeout of %i ms with one name server gives %o',
    (timeoutMs, expected) => {
      expect(resolverOptions(timeoutMs)).toEqual(expected);
    },
  );

  it.each([
    [8_000, 2, { timeout: 500, tries: 2, maxTimeout: 500 }],
    [8_000, 3, { timeout: 333, tries: 2, maxTimeout: 333 }],
    [1_600, 2, { timeout: 100, tries: 2, maxTimeout: 100 }],
    [1_600, 3, { timeout: 66, tries: 1, maxTimeout: 66 }],
    [8_000, 0, { timeout: 1_000, tries: 2, maxTimeout: 1_000 }],
  ])(
    'a request timeout of %i ms with %i name servers gives %o',
    (timeoutMs, serverCount, expected) => {
      expect(resolverOptions(timeoutMs, serverCount)).toEqual(expected);
    },
  );
});

describe('resolveAddresses', () => {
  it('returns every A and AAAA address', async () => {
    const fake = await startDns({
      'both.example': {
        A: ['93.184.216.34', '93.184.216.35'],
        AAAA: ['2606:4700::1111'],
      },
    });

    const addresses = await resolveAddresses('both.example', {
      timeoutMs: 8_000,
      servers: [fake.server],
    });

    expect(addresses).toEqual([
      '93.184.216.34',
      '93.184.216.35',
      '2606:4700::1111',
    ]);
    expect(fake.queries).toEqual(
      expect.arrayContaining([
        { name: 'both.example', type: A },
        { name: 'both.example', type: AAAA },
      ]),
    );
  });

  it.each([
    ['A', { A: ['93.184.216.34'] }, ['93.184.216.34']],
    ['AAAA', { AAAA: ['2606:4700::1111'] }, ['2606:4700::1111']],
  ])('resolves a name with only %s records', async (_type, zone, expected) => {
    const fake = await startDns({ 'one.example': zone });

    const addresses = await resolveAddresses('one.example', {
      timeoutMs: 8_000,
      servers: [fake.server],
    });

    expect(addresses).toEqual(expected);
  });

  it('keeps the addresses one query found when the other fails', async () => {
    const fake = await startDns({
      'half.example': { A: 'servfail', AAAA: ['2606:4700::1111'] },
    });

    const addresses = await resolveAddresses('half.example', {
      timeoutMs: 8_000,
      servers: [fake.server],
    });

    expect(addresses).toEqual(['2606:4700::1111']);
  });

  it.each([
    ['a name without records', 'empty.example', 'ENODATA'],
    ['a name that does not exist', 'missing.example', 'ENOTFOUND'],
    ['a failing server', 'broken.example', 'ESERVFAIL'],
  ])('rejects for %s', async (_case, name, code) => {
    const fake = await startDns({
      'empty.example': {},
      'broken.example': { A: 'servfail', AAAA: 'servfail' },
    });

    await expect(
      resolveAddresses(name, { timeoutMs: 8_000, servers: [fake.server] }),
    ).rejects.toMatchObject({ code });
  });

  it.each([
    ['one name server, tried twice', 1, 2],
    ['two name servers, each tried twice', 2, 2],
    // 66 ms is too short a wait to be worth a retry.
    ['three name servers, each tried once', 3, 1],
  ])(
    'gives up well within the request time with %s',
    async (_case, count, tries) => {
      const fakes: FakeDns[] = [];
      for (let i = 0; i < count; i++) {
        fakes.push(await startDns({ 'silent.example': { silent: true } }));
      }
      const started = performance.now();

      await expect(
        resolveAddresses('silent.example', {
          timeoutMs: 1_600,
          servers: fakes.map((fake) => fake.server),
        }),
      ).rejects.toMatchObject({ code: 'ETIMEOUT' });

      expect(performance.now() - started).toBeLessThan(1_600);
      const queries = fakes.flatMap((fake) => fake.queries);
      expect(queries.filter((q) => q.type === A)).toHaveLength(count * tries);
      expect(queries.filter((q) => q.type === AAAA)).toHaveLength(
        count * tries,
      );
    },
  );

  it('cancels its queries when the signal aborts', async () => {
    const fake = await startDns({ 'silent.example': { silent: true } });
    const reason = new Error('deadline');
    const abort = abortSoon(reason);

    await expect(
      resolveAddresses('silent.example', {
        timeoutMs: 1_600,
        signal: abort.signal,
        servers: [fake.server],
      }),
    ).rejects.toBe(reason);

    expect(abort.sinceAbort()).toBeLessThan(250);
    await delay(600); // a retry would have gone out within 400 ms of the first query
    expect(fake.queries).toHaveLength(2); // the first A and AAAA queries only
  });

  it('sends nothing once the signal has aborted', async () => {
    const fake = await startDns({ 'both.example': { A: ['93.184.216.34'] } });
    const reason = new Error('gone');

    await expect(
      resolveAddresses('both.example', {
        timeoutMs: 8_000,
        signal: AbortSignal.abort(reason),
        servers: [fake.server],
      }),
    ).rejects.toBe(reason);

    await delay(50);
    expect(fake.queries).toEqual([]);
  });
});

// The default lookup reads the process's name servers, pointed here at fake servers. Every answer is
// private, missing or never sent, so no test reaches the transport.
describe('createSafeFetch without an injected lookup', () => {
  /** Starts `count` fake servers and makes them the process's name servers. */
  async function useFakeNameServers(count = 1): Promise<FakeDns[]> {
    const fakes: FakeDns[] = [];
    for (let i = 0; i < count; i++) {
      fakes.push(
        await startDns({
          'private-v4.example': { A: ['10.0.0.1'] },
          'private-v6.example': { AAAA: ['fd12::1'] },
          'silent.example': { silent: true },
        }),
      );
    }
    dns.setServers(fakes.map((fake) => fake.server));
    return fakes;
  }

  const safeFetch = () => createSafeFetch({ userAgent: UA, selfOrigins: [] });

  /** The questions about `url`'s host that reached the fake servers. */
  function questionsAbout(fakes: FakeDns[], url: string) {
    return fakes
      .flatMap((fake) => fake.queries)
      .filter((q) => q.name === new URL(url).hostname);
  }

  it('asks the name servers for A and AAAA records and refuses a private A record', async () => {
    const fakes = await useFakeNameServers();
    const url = 'https://private-v4.example/';

    const result = await safeFetch()(url);

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
    expect(questionsAbout(fakes, url)).toEqual(
      expect.arrayContaining([
        { name: 'private-v4.example', type: A },
        { name: 'private-v4.example', type: AAAA },
      ]),
    );
  });

  it('refuses a host whose only address is a private AAAA record', async () => {
    const fakes = await useFakeNameServers();
    const url = 'https://private-v6.example/';

    const result = await safeFetch()(url);

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
    expect(questionsAbout(fakes, url)).not.toEqual([]);
  });

  it('reports a name that does not exist as dns', async () => {
    const fakes = await useFakeNameServers();
    const url = 'https://missing.example/';

    const result = await safeFetch()(url);

    expect(result).toMatchObject({ ok: false, code: 'dns' });
    expect(questionsAbout(fakes, url)).not.toEqual([]);
  });

  it.each([
    ['one name server', 1],
    ['two name servers', 2],
    ['three name servers', 3],
  ])(
    'reports an unanswered lookup as dns before the request deadline, with %s',
    async (_case, count) => {
      const fakes = await useFakeNameServers(count);
      const url = 'https://silent.example/';

      const result = await safeFetch()(url, { timeoutMs: 1_600 });

      // The request deadline would end the fetch as timeout: dns means the lookup gave up first.
      expect(result).toMatchObject({ ok: false, code: 'dns' });
      expect(questionsAbout(fakes, url)).not.toEqual([]);
    },
  );

  it('ends as timeout and cancels the queries when the caller aborts', async () => {
    const fakes = await useFakeNameServers();
    const url = 'https://silent.example/';
    const abort = abortSoon();

    const result = await safeFetch()(url, {
      timeoutMs: 1_600,
      signal: abort.signal,
    });

    expect(result).toMatchObject({ ok: false, code: 'timeout' });
    expect(abort.sinceAbort()).toBeLessThan(250);
    await delay(600); // a retry would have gone out within 400 ms of the first query
    expect(questionsAbout(fakes, url)).toHaveLength(2); // the first A and AAAA queries only
  });
});
