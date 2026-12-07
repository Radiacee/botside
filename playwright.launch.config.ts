import { defineConfig, devices } from '@playwright/test';
import { APP_ORIGIN, APP_PORT } from './fixtures/manifest';
import { LAUNCH_SITE } from './test/launch/site';

// `pnpm test:launch`: the checks that need the app built under a public address. The build
// bakes LAUNCH_SITE into every canonical link, robots.txt and the sitemap, and the fixture
// map sends that address to the app's own port, so that the engine can audit the build
// (test/launch/self-audit.spec.ts) and Lighthouse can score it (lighthouse.spec.ts). It uses
// the ports of `pnpm test:e2e` and the same `.next` folder: never run the two at once.
export default defineConfig({
  testDir: 'test/launch',
  workers: 1,
  timeout: 240_000,
  use: { ...devices['Desktop Chrome'], baseURL: APP_ORIGIN },
  webServer: {
    command: `pnpm build && pnpm start --port ${APP_PORT}`,
    url: APP_ORIGIN,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      BOTSIDE_SITE_URL: LAUNCH_SITE,
      BOTSIDE_FIXTURE_ORIGINS: `${LAUNCH_SITE}=${APP_ORIGIN}`,
    },
  },
});
