import type { SiteDefinition } from '../../server';

// The fixture server's own test site: each route exercises one server feature.
export const site: SiteDefinition = {
  defaultHeaders: { 'x-fixture-site': 'selftest' },
  routes: {
    '/moved': {
      status: 302,
      headers: { location: 'https://selftest.example/' },
    },
    '/echo': (req) => ({
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: req.path,
        q: req.query.get('q'),
        accept: req.headers.accept ?? null,
      }),
    }),
    '/alias': { file: 'public/index.html' },
    '/slow': {
      delayMs: 150,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body: 'late',
    },
    // The page of a streamed scan whose rows arrive in an observable order: robots.txt
    // answers at once, this page 1.5 seconds later.
    '/slow-page': { file: 'public/index.html', delayMs: 1500 },
    '/stall': {
      stallAfterHeaders: true,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    },
  },
  fallback: (req) =>
    req.path.startsWith('/fallback/')
      ? {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          body: `fallback for ${req.path}`,
        }
      : null,
};
