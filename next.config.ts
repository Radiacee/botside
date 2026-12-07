import type { NextConfig } from 'next';
import { HTML_LIMITED_BOTS_PATTERN } from './lib/fixes/next-metadata-in-head';
import { BOT_TOKEN } from './lib/site';

// Opt out of telemetry: next build and next dev load this config before they create a telemetry client.
process.env.NEXT_TELEMETRY_DISABLED ??= '1';

// Exported for the end-to-end specs, which compare the header with it.
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// The fixture sites the sample reports are built from.
const SAMPLE_FIXTURES = [
  './fixtures/sites/lumen/**/*',
  './fixtures/sites/northlight/**/*',
  './fixtures/sites/fernhill/**/*',
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ['guarded-fetch', 'undici'],
  // No `X-Powered-By: Next.js` on any answer: it tells a visitor nothing they need.
  poweredByHeader: false,
  // Botside's own fix for metadata that Next.js streams into the body: the pattern the
  // next-metadata-in-head fix prints, with BotsideBot added so that Botside's audit of itself
  // sees what the listed crawlers see. A listed user agent gets every page rendered at
  // request time, not from the prerender.
  htmlLimitedBots: new RegExp(`${BOT_TOKEN}|${HTML_LIMITED_BOTS_PATTERN}`),
  // A key is looked for anywhere in a route's name, so '/' is every route: no key names the
  // landing page alone. The landing page and the sample pages read these folders again when
  // a deployment regenerates them, and for a link-preview bot at request time.
  outputFileTracingIncludes: { '/': SAMPLE_FIXTURES },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Content-Security-Policy', value: contentSecurityPolicy }]
            : []),
        ],
      },
      {
        source: '/report',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/styleguide',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
    ];
  },
};

export default nextConfig;
