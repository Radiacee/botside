import type { SiteDefinition } from '../../server';

// The pages are up, but robots.txt answers 503, so crawlers must treat the whole site as
// disallowed until it recovers (RFC 9309 §2.3.1.4).
export const site: SiteDefinition = {
  routes: {
    '/robots.txt': {
      status: 503,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'retry-after': '120',
      },
      body: 'Service temporarily unavailable. Please try again shortly.\n',
    },
  },
};
