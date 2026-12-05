import { createSocket, type Socket } from 'node:dgram';
import dns from 'node:dns';
import { setTimeout as delay } from 'node:timers/promises';
import ipaddr from 'ipaddr.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { SafeFetchOptions } from '../types';
import { resolveAddresses, resolverOptions } from './dns-lookup';
import { createSafeFetch } from './safe-fetch';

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

const sockets: Socket[] = [];
const systemServers = dns.getServers();
afterEach(() => {
  dns.setServers(systemServers);
  for (const socket of sockets.splice(0)) socket.close();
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
  return { server: `127.0.0.1:${socket.address().port}`, queries };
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
    [8_000, { timeout: 1_000, tries: 2 }],
    [1_600, { timeout: 200, tries: 2 }],
    [800, { timeout: 100, tries: 2 }],
    [799, { timeout: 99, tries: 1 }],
    [300, { timeout: 37, tries: 1 }],
    [1, { timeout: 1, tries: 1 }],
  ])('a request timeout of %i ms gives %o', (timeoutMs, expected) => {
    expect(resolverOptions(timeoutMs)).toEqual(expected);
  });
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

  it('gives up after the derived tries, well within the request time', async () => {
    const fake = await startDns({ 'silent.example': { silent: true } });
    const started = performance.now();

    await expect(
      resolveAddresses('silent.example', {
        timeoutMs: 1_600,
        servers: [fake.server],
      }),
    ).rejects.toMatchObject({ code: 'ETIMEOUT' });

    expect(performance.now() - started).toBeLessThan(1_600);
    expect(fake.queries.filter((q) => q.type === A)).toHaveLength(2);
    expect(fake.queries.filter((q) => q.type === AAAA)).toHaveLength(2);
  });

  it('cancels its queries when the signal aborts', async () => {
    const fake = await startDns({ 'silent.example': { silent: true } });
    const controller = new AbortController();
    const reason = new Error('deadline');
    setTimeout(() => controller.abort(reason), 100);
    const started = performance.now();

    await expect(
      resolveAddresses('silent.example', {
        timeoutMs: 1_600,
        signal: controller.signal,
        servers: [fake.server],
      }),
    ).rejects.toBe(reason);

    expect(performance.now() - started).toBeLessThan(400);
    await delay(600); // a retry would have gone out about 400 ms in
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

// The default lookup reads the process's name servers, pointed here at the fake server. Every answer is
// private, missing or never sent, so no test reaches the transport.
describe('createSafeFetch without an injected lookup', () => {
  async function fetchWithFakeDns(url: string, options?: SafeFetchOptions) {
    const fake = await startDns({
      'private-v4.example': { A: ['10.0.0.1'] },
      'private-v6.example': { AAAA: ['fd12::1'] },
      'silent.example': { silent: true },
    });
    dns.setServers([fake.server]);
    const safeFetch = createSafeFetch({ userAgent: UA, selfOrigins: [] });
    const result = await safeFetch(url, options);
    // The questions reached the fake server, not the system's resolvers.
    expect(fake.queries.map((q) => q.name)).toContain(new URL(url).hostname);
    return { result, queries: fake.queries };
  }

  it('asks the name servers for A and AAAA records and refuses a private A record', async () => {
    const { result, queries } = await fetchWithFakeDns(
      'https://private-v4.example/',
    );

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
    expect(queries).toEqual(
      expect.arrayContaining([
        { name: 'private-v4.example', type: A },
        { name: 'private-v4.example', type: AAAA },
      ]),
    );
  });

  it('refuses a host whose only address is a private AAAA record', async () => {
    const { result } = await fetchWithFakeDns('https://private-v6.example/');

    expect(result).toMatchObject({ ok: false, code: 'blocked-address' });
  });

  it('reports a name that does not exist as dns', async () => {
    const { result } = await fetchWithFakeDns('https://missing.example/');

    expect(result).toMatchObject({ ok: false, code: 'dns' });
  });

  it('reports an unanswered lookup as dns before the request deadline', async () => {
    const { result } = await fetchWithFakeDns('https://silent.example/', {
      timeoutMs: 1_600,
    });

    expect(result).toMatchObject({ ok: false, code: 'dns' });
    expect(result.ms).toBeLessThan(1_600);
  });

  it('ends as timeout and cancels the queries when the caller aborts', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);

    const { result, queries } = await fetchWithFakeDns(
      'https://silent.example/',
      { timeoutMs: 1_600, signal: controller.signal },
    );

    expect(result).toMatchObject({ ok: false, code: 'timeout' });
    expect(result.ms).toBeLessThan(400);
    await delay(600); // a retry would have gone out about 400 ms in
    expect(queries).toHaveLength(2); // the first A and AAAA queries only
  });
});
