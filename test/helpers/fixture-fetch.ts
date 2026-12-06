import type { FixtureServer } from '@/fixtures/server';
import { createSafeFetch } from '@/lib/fetch/safe-fetch';
import { botUserAgent } from '@/lib/site';
import type { SafeFetch } from '@/lib/types';

// The Botside deployment the tests speak for: it names itself in the user agent and
// refuses to scan its own report and API.
const BOTSIDE_ORIGIN = 'https://botside.example';

/**
 * The real `SafeFetch`, reaching the fixture sites through their public origins: requests
 * to `https://<site>.example` go to the site's local port.
 */
export function createFixtureFetch(server: FixtureServer): SafeFetch {
  return createSafeFetch({
    userAgent: botUserAgent(BOTSIDE_ORIGIN),
    selfOrigins: [BOTSIDE_ORIGIN],
    hostMap: server.hostMap,
  });
}
