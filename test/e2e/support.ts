import AxeBuilder from '@axe-core/playwright';
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { APP_ORIGIN, CONTROL_PORT } from '../../fixtures/manifest';
import { RATE } from '../../lib/config';
import { API_PATHS } from '../../lib/pages';
import { botUserAgent } from '../../lib/site';

export { APP_ORIGIN };

/** The control server that `pnpm fixtures` starts beside the fixture sites. */
export const CONTROL_ORIGIN = `http://127.0.0.1:${CONTROL_PORT}`;

/** The user agent the app under test sends: BotsideBot of `APP_ORIGIN`. */
export const BOT_USER_AGENT = botUserAgent(APP_ORIGIN);

/**
 * The only URLs browser tests scan, each once per run (see "End-to-end scan budget" in the
 * Milestone 3 plan): the first test that needs a report scans it, later ones find it cached.
 */
export const SCANS: {
  lumen: string;
  slow: string;
  hostile: string;
  closed: string;
  cooldown: string;
  tidewater: string;
  fernhill: string;
  mcp: string;
} = {
  lumen: 'https://lumen-candle.example/products/amber-glow-candle?e2e=1',
  slow: 'https://selftest.example/slow-page?e2e=1',
  hostile: 'https://hostile.example/products/x?e2e=1',
  closed: 'https://closed-door.example/?e2e=1',
  cooldown: 'https://closed-door.example/?e2e=cooldown',
  tidewater: 'https://tidewater.example/?e2e=1',
  fernhill:
    'https://fernhill-botanics.example/product/monstera-deliciosa/?e2e=1',
  mcp: 'https://hostile.example/products/x?e2e=mcp',
};

/**
 * The misbehaving pages of the behaviors fixture site, under its two alias hosts so that
 * their scans have budgets of their own (see "End-to-end additions" in the Milestone 5
 * plan). Scanned only by abuse.spec.ts, each once: four of abuse-lab's six scans and two of
 * bomb-lab's.
 */
export const ABUSE: {
  redirectPrivate: string;
  redirectLoop: string;
  notHtml: string;
  oversize: string;
  gzipBomb: string;
  slowBody: string;
} = {
  redirectPrivate: 'https://abuse-lab.example/redirect-private?e2e=1',
  redirectLoop: 'https://abuse-lab.example/redirect-loop?e2e=1',
  notHtml: 'https://abuse-lab.example/png?e2e=1',
  oversize: 'https://abuse-lab.example/big?e2e=1',
  gzipBomb: 'https://bomb-lab.example/gzip-bomb?e2e=1',
  slowBody: 'https://bomb-lab.example/slow-body?e2e=1',
};

/**
 * The selftest site's slow page (it answers after 1.5 seconds, so a scan takes about 3),
 * under the slow-lab alias. Scanned only by limits.spec.ts (`cap-1`, `cap-2`, `cap-4`;
 * `cap-3` is refused before it counts) and presentation.spec.ts (`motion`): four of
 * slow-lab's six.
 */
export function SLOW(name: string): string {
  return `https://slow-lab.example/slow-page?e2e=${name}`;
}

/**
 * Six URLs on six hosts, for the summary limit. Scanned only by limits.spec.ts, each once
 * (closed-door then has three of its six scans).
 */
export const EXPLAIN_LIMIT: readonly string[] = [
  'https://loopcart-app.example/?e2e=limit',
  'https://guarded-shop.example/?e2e=limit',
  'https://catchall-spa.example/?e2e=limit',
  'https://flaky-robots.example/?e2e=limit',
  'https://brightside-ceramics.example/products/speckled-mug?e2e=limit',
  'https://closed-door.example/?e2e=limit',
];

// How close to its end a scan-count window may be when a test starts counting up to a
// limit: a test that needs longer waits for the next window.
const MIN_WINDOW_LEFT_MS = 15_000;

/**
 * Waits for the next scan-count window when the current one ends within
 * `MIN_WINDOW_LEFT_MS`, so the scans a test counts all fall in one window. Windows start
 * at multiples of `RATE.windowMs` (lib/http/rate-limit.ts), and the runner and the app
 * share a clock.
 */
export async function waitIfWindowEndsSoon(): Promise<void> {
  const left = RATE.windowMs - (Date.now() % RATE.windowMs);
  if (left < MIN_WINDOW_LEFT_MS) {
    test.slow();
    await sleep(left + 250);
  }
}

/** The MCP endpoint of the app under test. */
export const MCP_URL = `${APP_ORIGIN}${API_PATHS.mcp}`;

/**
 * A real MCP client over HTTP to `MCP_URL`, whose requests come from the client address
 * `198.51.100.<client>`, with `headers` added. It speaks the 2025 handshake unless `mode` is
 * 'auto'.
 */
export async function connectMcp(options: {
  client: number;
  mode?: 'legacy' | 'auto';
  headers?: Record<string, string>;
}): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: {
      headers: {
        'x-forwarded-for': `198.51.100.${options.client}`,
        ...options.headers,
      },
    },
  });
  const client = new Client(
    { name: 'botside-e2e', version: '1.0.0' },
    { versionNegotiation: { mode: options.mode ?? 'legacy' } },
  );
  await client.connect(transport);
  return client;
}

/**
 * Browser context options that make every request come from the client address
 * `198.51.100.<n>`, for `test.use(asClient(n))`. Spec files take n from 21 up.
 */
export function asClient(n: number): {
  extraHTTPHeaders: Record<string, string>;
} {
  return { extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${n}` } };
}

/** The report page of `url`, with `platform` when one is given. */
export function reportHref(url: string, platform?: string): string {
  const href = `/report?url=${encodeURIComponent(url)}`;
  return platform === undefined
    ? href
    : `${href}&platform=${encodeURIComponent(platform)}`;
}

/** Empties the fixture sites' request log. */
export async function resetFixtureLog(
  request: APIRequestContext,
): Promise<void> {
  expect((await request.post(`${CONTROL_ORIGIN}/__reset`)).status()).toBe(204);
}

/** The requests the fixture sites have received since the last reset. */
export async function fixtureLog(
  request: APIRequestContext,
): Promise<{ site: string; path: string; headers: Record<string, string> }[]> {
  const res = await request.get(`${CONTROL_ORIGIN}/__log`);
  expect(res.status()).toBe(200);
  return res.json();
}

/**
 * Opens the report page, types `url` into the URL form and submits it: the same-origin
 * navigation that may start a scan. Resolves once `/report?url=…` has committed. The
 * locator assumes the form has a single submit button; with more, the click fails as
 * ambiguous rather than picking one.
 */
export async function submitScan(page: Page, url: string): Promise<void> {
  await page.goto('/report');
  const form = page.locator('[data-ui="url-form"]');
  await form.getByRole('textbox').fill(url);
  await Promise.all([
    page.waitForURL(
      (target) =>
        target.pathname === '/report' && target.searchParams.has('url'),
      { waitUntil: 'commit' },
    ),
    form
      .locator(
        'button:not([type]), button[type="submit"], input[type="submit"]',
      )
      .click(),
  ]);
}

/** `submitScan`, then waits up to 40 seconds for the report to be on the page. */
export async function ensureReport(page: Page, url: string): Promise<void> {
  await submitScan(page, url);
  await expect(page.locator('[data-ui="report"]')).toBeVisible({
    timeout: 40_000,
  });
}

/** Runs axe's default rules on the page and expects no violation. */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}
