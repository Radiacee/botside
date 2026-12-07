import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let server: Server;
let port: number;

beforeAll(async () => {
  server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('the global fetch under Vitest', () => {
  it.each([
    ['https://ai-gateway.vercel.sh/v4/ai', 'ai-gateway.vercel.sh'],
    ['https://example.com/', 'example.com'],
  ])('refuses %s, naming its host', async (url, host) => {
    const failure = fetch(url);
    await expect(failure).rejects.toThrow('Tests never contact real hosts');
    await expect(failure).rejects.toThrow(host);
  });

  it('refuses a Request for a real host', async () => {
    await expect(fetch(new Request('https://example.com/x'))).rejects.toThrow(
      'Tests never contact real hosts: example.com',
    );
  });

  it('refuses an address it cannot read', async () => {
    await expect(fetch('not a url')).rejects.toThrow(
      'Tests never contact real hosts',
    );
  });

  it('reaches a server on a loopback address', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });
});
