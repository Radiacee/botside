import type { SiteDefinition } from '../../server';

// Behind a bot-challenge service: only robots.txt (in public/) gets through, every other
// path answers 403 with the challenge page.
export const site: SiteDefinition = {
  fallback: () => ({
    status: 403,
    file: 'challenge.html',
    headers: {
      'cf-mitigated': 'challenge',
      'cache-control':
        'private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'same-origin',
    },
  }),
};
