import { defineConfig, devices } from '@playwright/test';
import { CONTROL_PORT, fixtureOriginsEnv } from './fixtures/manifest';

export default defineConfig({
  testDir: 'test/e2e',
  // One app server holds the scan counts and the report cache that the tests rely on, so
  // the tests run one at a time.
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3100',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      // The fixture sites hold no state but a request log, which the tests reset before
      // they read it, so a running set is reused.
      command: 'pnpm fixtures',
      url: `http://127.0.0.1:${CONTROL_PORT}/__health`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Always a fresh app: a running one would bring its cached reports and scan counts.
      command: 'pnpm start --port 3100',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: false,
      env: {
        BOTSIDE_SITE_URL: 'http://127.0.0.1:3100',
        BOTSIDE_FIXTURE_ORIGINS: fixtureOriginsEnv(),
      },
    },
  ],
});
