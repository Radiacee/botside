import { defineConfig, devices } from '@playwright/test';
import {
  APP_ORIGIN,
  APP_PORT,
  CONTROL_PORT,
  fixtureOriginsEnv,
} from './fixtures/manifest';
import { APP_LOG } from './test/e2e/app-log';

export default defineConfig({
  testDir: 'test/e2e',
  // One app server holds the scan counts and the report cache that the tests rely on, so
  // the tests run one at a time.
  workers: 1,
  use: {
    baseURL: APP_ORIGIN,
  },
  expect: {
    toMatchAriaSnapshot: {
      pathTemplate: '{testDir}/__snapshots__/{arg}{ext}',
    },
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
      // The build runs here so that it and the server see one environment: static pages
      // bake the site URL in. The output is shown and also copied to `APP_LOG`, where the
      // header sweep looks for error lines.
      command: `(pnpm build && pnpm start --port ${APP_PORT}) 2>&1 | tee ${JSON.stringify(APP_LOG)}`,
      stdout: 'pipe',
      url: APP_ORIGIN,
      timeout: 240_000,
      reuseExistingServer: false,
      env: {
        BOTSIDE_SITE_URL: APP_ORIGIN,
        BOTSIDE_FIXTURE_ORIGINS: fixtureOriginsEnv(),
        // The summary is on, and `none` means the app under test holds no model to call,
        // whatever the developer's environment holds (rule A6).
        BOTSIDE_AI_SUMMARY: '1',
        BOTSIDE_AI_MODEL: 'none',
      },
    },
  ],
});
