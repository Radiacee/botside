import type { SiteDefinition } from '../../server';

// A staging copy kept out of search engines with a header on every response, in addition
// to the robots meta tag in its pages.
export const site: SiteDefinition = {
  defaultHeaders: { 'x-robots-tag': 'noindex' },
};
