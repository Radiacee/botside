import { defineConfig, devices } from '@playwright/test';
import { APP_ORIGIN } from './fixtures/manifest';
import base from './playwright.config';

// `pnpm screenshots` (capture.spec.ts): full-page PNGs of the landing page, a sample report, a
// live report and the developers page at three widths, and the sample report as a PDF, for the
// owner. Set BOTSIDE_SHOTS_DIR to a folder outside the repository; these are never committed.
// `pnpm screenshots:readme` (readme.spec.ts): the README's three screenshots, the only ones
// committed, into docs/screenshots/ (the spec sets its own viewport and scale factor).
export default defineConfig({
  testDir: 'test/screenshots',
  workers: 1,
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: APP_ORIGIN,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  },
  webServer: base.webServer,
});
