import { LIMITS } from '../../config';
import type {
  CheckDefinition,
  CheckOutcome,
  Detail,
  FetchErrorCode,
  FetchOk,
  PageSnapshot,
  Snapshot,
} from '../../types';
import { pageReadable } from '../context';
import {
  type NamedChallenge,
  robotsChallenge,
  unreachableSite,
  type UnreachableSite,
} from '../facts';
import { clip } from '../wording';

// Failures of the site itself; robots.txt rules and Botside's own limits are not among them.
type SiteFailure = Exclude<
  FetchErrorCode,
  'robots-disallowed' | 'budget-exceeded' | 'self-scan'
>;

const FAILURES: Readonly<Record<SiteFailure, string>> = {
  'invalid-url':
    "The page's address, or a redirect it sends, is not a valid web address, so crawlers cannot load the page.",
  'blocked-url':
    'The page redirects to an address Botside does not fetch (an IP address, a non-standard port, a local host name or one with a password), which usually means a misconfigured redirect.',
  dns: "The site's domain name could not be found, so crawlers cannot reach the page.",
  'blocked-address':
    "The site's domain points to a private or reserved network address, which public crawlers cannot reach.",
  timeout: `The page did not finish loading within ${LIMITS.requestTimeoutMs / 1000} seconds, so crawlers may give up on it.`,
  'too-many-redirects': `The page redirected more than ${LIMITS.maxRedirects} times without arriving, so crawlers may give up before they reach it.`,
  tls: 'The secure connection to the site failed, for example because of a certificate problem, so crawlers cannot load the page.',
  network: 'The connection to the site failed before the page arrived.',
  'bad-content-type':
    'The address returns a file, such as an image or a download, instead of a web page, so there is no page for crawlers to read.',
};

// What an error status means, in a few plain words.
const STATUS_MEANINGS: Readonly<Record<number, string>> = {
  400: 'bad request',
  401: 'login required',
  403: 'access denied',
  404: 'page not found',
  410: 'page removed',
  451: 'blocked for legal reasons',
  500: 'server error',
  502: 'server unavailable',
  503: 'server unavailable',
  504: 'server timed out',
};

export const check: CheckDefinition = {
  id: 'reach.fetch',
  group: 'reach',
  title: 'Bots can load the page',
  evidence: {
    level: 'strong',
    scope: 'What an unverified cloud client receives',
    sourceIds: ['vercel-ai-crawler'],
  },
  weight: 'critical',
  fixIds: ['bot-challenge'],
  run: (s) => {
    const { page } = s;
    const { result } = page;
    if (!result.ok) {
      const details: Detail[] = [
        { label: 'Error', value: result.code },
        { label: 'Time', value: `${result.ms} ms` },
      ];
      if (result.code === 'robots-disallowed') {
        const site = unreachableSite(s);
        if (site !== null) return unreachableOutcome(site);
        const challenge = robotsChallenge(s);
        const robots = s.records.robots;
        if (challenge !== null && robots?.result.ok) {
          return robotsChallengeOutcome(challenge, robots.url, robots.result);
        }
        const target = refusedRedirect(s, result.url);
        return {
          status: 'unknown',
          summary: robotsSummary(s, target),
          details:
            target === null
              ? details
              : [
                  { label: 'Redirect target', value: clip(target, 160) },
                  ...details,
                ],
        };
      }
      if (result.code === 'budget-exceeded') {
        return {
          status: 'unknown',
          summary:
            'The scan reached its time or request limit before it could load the page, so Botside could not check it.',
          details,
        };
      }
      if (result.code === 'self-scan') {
        return {
          status: 'unknown',
          summary:
            'The page leads back to Botside, which does not scan itself.',
          details,
        };
      }
      return { status: 'fail', summary: FAILURES[result.code], details };
    }
    const details = responseDetails(result);
    if (page.challenge.challenged) return challengeOutcome(page, details);
    if (pageReadable(page)) {
      return {
        status: 'pass',
        summary: `The page loaded normally for a crawler that runs no JavaScript (HTTP ${result.status} in ${result.ms} ms).`,
        details,
      };
    }
    return { status: 'fail', summary: unreadableSummary(result), details };
  },
};

/**
 * The site could not be reached: robots.txt, requested first, failed as the page request
 * would have, so the page was not requested (RFC 9309).
 */
function unreachableOutcome(site: UnreachableSite): CheckOutcome {
  return {
    status: 'fail',
    summary: FAILURES[site.code],
    details: [
      { label: 'Request', value: clip(site.url, 160) },
      { label: 'Error', value: site.code },
      { label: 'Time', value: `${site.ms} ms` },
    ],
  };
}

/**
 * A bot challenge answered for robots.txt, so Botside, which obeys robots.txt, could not read
 * the site's rules and did not request the page. Crawlers that are not verified most likely
 * get the same challenge for the page.
 */
function robotsChallengeOutcome(
  challenge: NamedChallenge,
  robotsUrl: string,
  result: FetchOk,
): CheckOutcome {
  return {
    status: 'warn',
    summary: `${challenge.vendor} answered BotsideBot with a bot challenge instead of this site's robots.txt, so Botside could not read the site's rules and did not load the page; unverified crawlers are likely challenged the same way, and verified AI crawlers may be treated differently.`,
    details: [
      { label: 'Request', value: clip(robotsUrl, 160) },
      ...(challenge.signal === null
        ? []
        : [{ label: 'Challenge signal', value: challenge.signal }]),
      { label: 'HTTP status', value: String(result.status) },
      { label: 'Time', value: `${result.ms} ms` },
    ],
    fixIds: ['bot-challenge'],
  };
}

function robotsSummary(s: Snapshot, redirectTarget: string | null): string {
  if (s.robots.state === 'unreachable') {
    return "This site's robots.txt could not be fetched, so Botside treated every page as off-limits and did not load this one.";
  }
  return redirectTarget === null
    ? "This site's robots.txt disallows this page for BotsideBot, so Botside did not load it."
    : "This page redirects to a URL that this site's robots.txt disallows for Botside, so Botside did not follow the redirect.";
}

/**
 * The redirect target robots.txt refused, when the refusal names a URL other than the
 * audited one: the page itself was requested, and only the hop it redirects to was not.
 */
function refusedRedirect(s: Snapshot, url: string | undefined): string | null {
  if (url === undefined) return null;
  const refused = URL.parse(url)?.href ?? url;
  const audited = URL.parse(s.input.url)?.href ?? s.input.url;
  return refused === audited ? null : url;
}

function challengeOutcome(page: PageSnapshot, details: Detail[]): CheckOutcome {
  const { vendor, signal } = page.challenge;
  const who = vendor === null ? 'The site' : vendor;
  return {
    status: 'warn',
    summary: `${who} answered BotsideBot with a bot challenge instead of the page, so unverified crawlers cannot read it; verified AI crawlers may be treated differently.`,
    details:
      signal === null
        ? details
        : [{ label: 'Challenge signal', value: signal }, ...details],
    fixIds: ['bot-challenge'],
  };
}

// A response that is not a readable 2xx HTML page.
function unreadableSummary(result: FetchOk): string {
  const { status } = result;
  if (status >= 200 && status < 300) {
    const type = (result.headers['content-type'] ?? '').split(';')[0].trim();
    const what = type === '' ? 'content' : `${type} content`;
    return `The address answered with ${what} that is not an HTML page, so there is no page for crawlers to read.`;
  }
  if (status >= 300 && status < 400) {
    return `The page answered with a redirect (HTTP ${status}) that crawlers cannot follow, so they never reach the content.`;
  }
  const meaning = STATUS_MEANINGS[status];
  const code =
    meaning === undefined ? `HTTP ${status}` : `HTTP ${status}, ${meaning}`;
  return `The page answered with an error (${code}), so crawlers get no content.`;
}

function responseDetails(result: FetchOk): Detail[] {
  return [
    { label: 'HTTP status', value: String(result.status) },
    { label: 'Final URL', value: result.finalUrl },
    { label: 'Redirects', value: String(result.redirects.length) },
    {
      label: 'Size',
      value: result.truncated
        ? `${formatBytes(result.bytes)} (only the first ${formatBytes(LIMITS.maxHtmlBytes)} were read)`
        : formatBytes(result.bytes),
    },
    { label: 'Time', value: `${result.ms} ms` },
  ];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
