/** The token BotsideBot answers to in robots.txt and in its user agent. */
export const BOT_TOKEN = 'BotsideBot';

/** Botside's own public origin, without a trailing slash. */
export function siteUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.BOTSIDE_SITE_URL) return env.BOTSIDE_SITE_URL.replace(/\/+$/, '');
  if (env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return 'http://localhost:3000';
}

/** The only user agent Botside sends. */
export function botUserAgent(site: string = siteUrl()): string {
  return `Mozilla/5.0 (compatible; ${BOT_TOKEN}/1.0; +${site}/bot)`;
}

// Vercel's system variables that name hosts of this deployment, without a scheme.
const VERCEL_HOST_VARIABLES = [
  'VERCEL_PROJECT_PRODUCTION_URL',
  'VERCEL_URL',
  'VERCEL_BRANCH_URL',
] as const;

/**
 * Every origin Botside itself is served on, without duplicates: `siteUrl(env)`, then
 * `https://` and each of `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL` and
 * `VERCEL_BRANCH_URL` that is set and is a bare host name.
 */
export function selfOrigins(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const origins = [siteUrl(env)];
  for (const name of VERCEL_HOST_VARIABLES) {
    const host = env[name];
    if (host && URL.parse(`https://${host}`)?.host === host) {
      origins.push(`https://${host}`);
    }
  }
  return [...new Set(origins)];
}

/**
 * The source repository's address from `BOTSIDE_REPO_URL`, when it is an `https:` URL
 * without credentials; else null, and no source link is shown.
 */
export function repoUrl(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const value = env.BOTSIDE_REPO_URL;
  if (value === undefined) return null;
  const url = URL.parse(value);
  return url !== null &&
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === ''
    ? value
    : null;
}
