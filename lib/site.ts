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
