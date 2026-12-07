/**
 * A fixture site: served on 127.0.0.1:<port>, seen by the engine as its public origin.
 * `aliases` are other public origins that reach the same site, such as a CDN host it serves
 * files from: requests go to the port, so the site cannot tell which host was used.
 */
export interface FixtureSite {
  slug: string;
  port: number;
  publicOrigin: string;
  aliases?: readonly string[];
  entryPath: string;
}

const ALLOWED_OFFSETS = [200, 400, 600, 800];

/**
 * The port offset of `BOTSIDE_PORT_OFFSET`: 0 when it is unset or empty, else 200, 400, 600
 * or 800 as given, so that two checkouts can run their end-to-end tests at once. Throws for
 * any other value.
 */
export function portOffset(value: string | undefined): number {
  if (value === undefined || value === '') return 0;
  const offset = ALLOWED_OFFSETS.find((allowed) => String(allowed) === value);
  if (offset === undefined) {
    throw new Error(
      `BOTSIDE_PORT_OFFSET must be 200, 400, 600 or 800 when it is set, not ${JSON.stringify(value)}.`,
    );
  }
  return offset;
}

/** What every fixed port below is shifted by. */
export const PORT_OFFSET = portOffset(process.env.BOTSIDE_PORT_OFFSET);

/** The port the end-to-end tests serve the app on. */
export const APP_PORT = 3100 + PORT_OFFSET;
export const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;

// The manifest ports before the offset.
const SITES: readonly FixtureSite[] = [
  // slow-lab is the same site under a name with a scan budget of its own (the slow-page
  // scans of the end-to-end tests).
  {
    slug: 'selftest',
    port: 4100,
    publicOrigin: 'https://selftest.example',
    aliases: ['https://slow-lab.example'],
    entryPath: '/',
  },
  {
    slug: 'tidewater',
    port: 4101,
    publicOrigin: 'https://tidewater.example',
    entryPath: '/',
  },
  {
    slug: 'lumen',
    port: 4102,
    publicOrigin: 'https://lumen-candle.example',
    entryPath: '/products/amber-glow-candle',
  },
  {
    slug: 'northlight',
    port: 4103,
    publicOrigin: 'https://northlight-studio.example',
    entryPath: '/',
  },
  {
    slug: 'fernhill',
    port: 4104,
    publicOrigin: 'https://fernhill-botanics.example',
    entryPath: '/product/monstera-deliciosa/',
  },
  {
    slug: 'loopcart',
    port: 4105,
    publicOrigin: 'https://loopcart-app.example',
    entryPath: '/',
  },
  {
    slug: 'guarded',
    port: 4106,
    publicOrigin: 'https://guarded-shop.example',
    entryPath: '/',
  },
  {
    slug: 'staging',
    port: 4107,
    publicOrigin: 'https://staging-brightside.example',
    entryPath: '/',
  },
  {
    slug: 'closed',
    port: 4108,
    publicOrigin: 'https://closed-door.example',
    entryPath: '/',
  },
  {
    slug: 'brightside',
    port: 4109,
    publicOrigin: 'https://brightside-ceramics.example',
    entryPath: '/products/speckled-mug',
  },
  // Lists its sitemap on an assets host, another origin.
  {
    slug: 'streamed',
    port: 4110,
    publicOrigin: 'https://streamed-meta.example',
    aliases: ['https://assets.streamed-meta.example'],
    entryPath: '/',
  },
  {
    slug: 'flaky',
    port: 4111,
    publicOrigin: 'https://flaky-robots.example',
    entryPath: '/',
  },
  {
    slug: 'catchall',
    port: 4112,
    publicOrigin: 'https://catchall-spa.example',
    entryPath: '/',
  },
  {
    slug: 'hostile',
    port: 4113,
    publicOrigin: 'https://hostile.example',
    entryPath: '/products/x',
  },
  // Audited at various paths; /ok is its plain 200 HTML page. abuse-lab and bomb-lab are
  // the same site under names with scan budgets of their own (the abuse end-to-end tests).
  {
    slug: 'behaviors',
    port: 4114,
    publicOrigin: 'https://behaviors.example',
    aliases: ['https://abuse-lab.example', 'https://bomb-lab.example'],
    entryPath: '/ok',
  },
];

export const FIXTURE_SITES: readonly FixtureSite[] = SITES.map((site) => ({
  ...site,
  port: site.port + PORT_OFFSET,
}));

/** Port of the control server (`/__health`, `/__log`, `/__reset`) that `pnpm fixtures` starts. */
export const CONTROL_PORT = 4199 + PORT_OFFSET;

/** Public origin (aliases included) → `http://127.0.0.1:<port>`, using the manifest ports. */
export function hostMap(
  sites: readonly FixtureSite[] = FIXTURE_SITES,
): Record<string, string> {
  return Object.fromEntries(
    sites.flatMap((site) =>
      publicOrigins(site).map((origin) => [
        origin,
        `http://127.0.0.1:${site.port}`,
      ]),
    ),
  );
}

/** Every public origin that reaches `site`: its own, then its aliases. */
export function publicOrigins(site: FixtureSite): string[] {
  return [site.publicOrigin, ...(site.aliases ?? [])];
}

/** The `BOTSIDE_FIXTURE_ORIGINS` value: `https://a.example=http://127.0.0.1:4101,…`. */
export function fixtureOriginsEnv(
  sites: readonly FixtureSite[] = FIXTURE_SITES,
): string {
  return Object.entries(hostMap(sites))
    .map(([publicOrigin, local]) => `${publicOrigin}=${local}`)
    .join(',');
}
