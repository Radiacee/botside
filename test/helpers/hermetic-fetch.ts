// Vitest setup file: the global `fetch` reaches loopback addresses only, so no test can call
// a real host or a model API by accident. SafeFetch does not use the global `fetch`.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const realFetch = globalThis.fetch;

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = URL.parse(String(input instanceof Request ? input.url : input));
  if (url === null || !LOOPBACK.has(url.hostname)) {
    return Promise.reject(
      new Error(
        `Tests never contact real hosts: ${url?.host ?? 'an unreadable address'}`,
      ),
    );
  }
  return realFetch(input, init);
}) as typeof fetch;
