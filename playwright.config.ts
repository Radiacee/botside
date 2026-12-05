import { defineConfig, devices } from '@playwright/test';
import { CONTROL_PORT, fixtureOriginsEnv } from './fixtures/manifest';

export default defineConfig({
  testDir: 'test/e2e',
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
      command: 'pnpm fixtures',
      url: `http://127.0.0.1:${CONTROL_PORT}/__health`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm start --port 3100',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: !process.env.CI,
      env: {
        BOTSIDE_SITE_URL: 'http://127.0.0.1:3100',
        BOTSIDE_FIXTURE_ORIGINS: fixtureOriginsEnv(),
      },
    },
  ],
});
