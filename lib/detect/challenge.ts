import type { ChallengeDetection, FetchOk, FetchResult } from '../types';
import { titleText } from './html-scan';

// Titles of challenge interstitials.
const CHALLENGE_TITLES: readonly { title: string; vendor: string }[] = [
  { title: 'Just a moment...', vendor: 'Cloudflare' },
  { title: 'Attention Required!', vendor: 'Cloudflare' },
];

// Scripts and elements of challenge pages.
const BODY_MARKERS: readonly { marker: string; vendor: string }[] = [
  { marker: '/cdn-cgi/challenge-platform/', vendor: 'Cloudflare' },
  { marker: 'captcha-delivery.com', vendor: 'DataDome' },
  { marker: 'px-captcha', vendor: 'PerimeterX' },
  { marker: '_Incapsula_Resource', vendor: 'Imperva' },
];

type ChallengeRule = (response: FetchOk) => ChallengeDetection | null;

// Cloudflare labels the challenges it serves, whatever the status.
const cfMitigatedHeader: ChallengeRule = ({ headers }) => {
  const value: string | undefined = headers['cf-mitigated'];
  return value?.trim().toLowerCase() === 'challenge'
    ? challenged('Cloudflare', 'header cf-mitigated: challenge')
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

// A challenge script or element. Some services add the same scripts to ordinary pages,
// so a marker counts only on a response that is not 2xx.
const bodyMarker: ChallengeRule = ({ status, body }) => {
  if (status >= 200 && status < 300) return null;
  const known = BODY_MARKERS.find((entry) => body.includes(entry.marker));
  return known
    ? challenged(known.vendor, `body marker ${known.marker} (status ${status})`)
    : null;
};

// Rate limiting withholds the page without naming who did it.
const tooManyRequests: ChallengeRule = ({ status }) =>
  status === 429 ? challenged(null, 'status 429') : null;

// The bot-challenge signals, in the table's order; the first that fires is reported.
const RULES: readonly ChallengeRule[] = [
  cfMitigatedHeader,
  challengeTitle,
  bodyMarker,
  tooManyRequests,
];

/** Whether a response is a bot challenge instead of the page. A failed fetch is not one. */
export function detectChallenge(result: FetchResult): ChallengeDetection {
  if (result.ok) {
    for (const rule of RULES) {
      const found = rule(result);
      if (found) return found;
    }
  }
  return { challenged: false, vendor: null, signal: null };
}

function challenged(vendor: string | null, signal: string): ChallengeDetection {
  return { challenged: true, vendor, signal };
}
