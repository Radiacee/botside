import type { ChallengeDetection, FetchOk, FetchResult } from '../types';
import { titleText } from './html-scan';

// Titles of challenge interstitials.
const CHALLENGE_TITLES: readonly { title: string; vendor: string }[] = [
  { title: 'Just a moment...', vendor: 'Cloudflare' },
  { title: 'Attention Required!', vendor: 'Cloudflare' },
];

// The statuses a challenge page answers with (the spec: "403/429/503 with challenge body").
const CHALLENGE_STATUSES: readonly number[] = [403, 429, 503];

// Titles of challenge pages that are read as body markers: on any challenge status, 429
// included, since Vercel answers its challenge with a 429.
const MARKER_TITLES: readonly { title: string; vendor: string }[] = [
  { title: 'Vercel Security Checkpoint', vendor: 'Vercel' },
];

// Scripts and elements of challenge pages.
const BODY_MARKERS: readonly { marker: string; vendor: string }[] = [
  { marker: '/cdn-cgi/challenge-platform/', vendor: 'Cloudflare' },
  { marker: 'captcha-delivery.com', vendor: 'DataDome' },
  { marker: 'px-captcha', vendor: 'PerimeterX' },
  { marker: '_Incapsula_Resource', vendor: 'Imperva' },
];

/**
 * The vendors that a challenge rule can name, each once, in the order the tables first name
 * them. The `cf-mitigated` header rule names Cloudflare, as the title table does, and the
 * `x-vercel-mitigated` header rule names Vercel, as the marker title table does.
 */
export const CHALLENGE_VENDORS: readonly string[] = [
  ...new Set(
    [...CHALLENGE_TITLES, ...MARKER_TITLES, ...BODY_MARKERS].map(
      ({ vendor }) => vendor,
    ),
  ),
];

type ChallengeRule = (response: FetchOk) => ChallengeDetection | null;

// Cloudflare labels the challenges it serves, whatever the status.
const cfMitigatedHeader: ChallengeRule = ({ headers }) => {
  const value: string | undefined = headers['cf-mitigated'];
  return value?.trim().toLowerCase() === 'challenge'
    ? challenged('Cloudflare', 'header cf-mitigated: challenge')
    : null;
};

// Vercel labels the challenges it serves the same way, under its own header.
const vercelMitigatedHeader: ChallengeRule = ({ headers }) => {
  const value: string | undefined = headers['x-vercel-mitigated'];
  return value?.trim().toLowerCase() === 'challenge'
    ? challenged('Vercel', 'header x-vercel-mitigated: challenge')
    : null;
};

// An interstitial's title, on a 403 or 503.
const challengeTitle: ChallengeRule = ({ status, body }) => {
  if (status !== 403 && status !== 503) return null;
  const title = titleText(body);
  if (title === null) return null;
  const known = CHALLENGE_TITLES.find((entry) => title.startsWith(entry.title));
  return known
    ? challenged(known.vendor, `title "${known.title}" (status ${status})`)
    : null;
};

// A challenge page's title that is read as a body marker, on a challenge status.
const markerTitle: ChallengeRule = ({ status, body }) => {
  if (!CHALLENGE_STATUSES.includes(status)) return null;
  const title = titleText(body);
  const known =
    title === null
      ? undefined
      : MARKER_TITLES.find((entry) => title.startsWith(entry.title));
  return known
    ? challenged(known.vendor, `title "${known.title}" (status ${status})`)
    : null;
};

// A challenge script or element, on a challenge status. Some services add the same
// scripts to every page they serve, including a site's own 404 or 500 page, so a marker
// on any other status is not a challenge.
const bodyMarker: ChallengeRule = ({ status, body }) => {
  if (!CHALLENGE_STATUSES.includes(status)) return null;
  const known = BODY_MARKERS.find((entry) => body.includes(entry.marker));
  return known
    ? challenged(known.vendor, `body marker ${known.marker} (status ${status})`)
    : null;
};

// Rate limiting withholds the page without naming who did it.
const tooManyRequests: ChallengeRule = ({ status }) =>
  status === 429 ? challenged(null, 'status 429') : null;

// The signals of a challenge page itself: a service's challenge header or a challenge title.
const PAGE_RULES: readonly ChallengeRule[] = [
  cfMitigatedHeader,
  vercelMitigatedHeader,
  challengeTitle,
  markerTitle,
];

// The bot-challenge signals, in the table's order; the first that fires is reported.
const RULES: readonly ChallengeRule[] = [
  ...PAGE_RULES,
  bodyMarker,
  tooManyRequests,
];

/** Whether a response is a bot challenge instead of the page. A failed fetch is not one. */
export function detectChallenge(result: FetchResult): ChallengeDetection {
  return firstFound(RULES, result);
}

/**
 * Whether a response is a challenge page by a service's challenge header or a challenge
 * title alone. Script and element markers are left out, since services inject them into a
 * site's own pages, error pages included, and so is a bare 429. Used for robots.txt, where
 * an answer counted as a challenge stops the whole scan.
 */
export function detectChallengePage(result: FetchResult): ChallengeDetection {
  return firstFound(PAGE_RULES, result);
}

function firstFound(
  rules: readonly ChallengeRule[],
  result: FetchResult,
): ChallengeDetection {
  if (result.ok) {
    for (const rule of rules) {
      const found = rule(result);
      if (found) return found;
    }
  }
  return { challenged: false, vendor: null, signal: null };
}

function challenged(vendor: string | null, signal: string): ChallengeDetection {
  return { challenged: true, vendor, signal };
}
