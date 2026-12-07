import { countText } from '../audit/facts';
import { getCheck } from '../audit/registry';
import { PLACEHOLDER_ORIGIN, safeOrigin } from '../fixes/escape';
import { platformName } from '../fixes/vocabulary';
import { CHECK_IDS, type CheckId, type Platform } from '../ids';
import { siteUrl as defaultSiteUrl } from '../site';
import type { AuditReport, CheckResult } from '../types';
import { reportSections } from './sections';

export interface ClientEmailOptions {
  platform?: Platform; // default: the detected platform
  siteUrl?: string; // default: siteUrl()
  senderName?: string;
  recipientName?: string;
}

export interface ClientEmail {
  subject: string;
  body: string; // plain text
}

const SUBJECT_START = 'What AI crawlers receive from ';
const MAX_SUBJECT_CHARS = 100;
const MAX_NAME_CHARS = 80;
const LISTED_CHECKS = 3;
const NAME_SPACE = /[\s\p{Cc}]+/gu;

/**
 * A plain-text email that tells a client what Botside found (spec §5.2, the "copy client
 * email" action). It uses none of the report's free text: only the host through
 * `safeOrigin`, numbers, statuses, the URL-encoded page address in the link and the
 * registry's check titles. The names are the sender's own input, cleaned to one line.
 */
export function clientEmail(
  report: AuditReport,
  options: ClientEmailOptions = {},
): ClientEmail {
  const detected = report.detection.platform;
  const platform = options.platform ?? detected;
  const host = siteHost(report);
  const subjectName =
    SUBJECT_START.length + host.length <= MAX_SUBJECT_CHARS
      ? host
      : 'your site';
  const sections = reportSections(report);
  const fixList = sections.fixList.filter(isKnownCheck);

  let link = `${options.siteUrl ?? defaultSiteUrl()}/report?url=${encodeURIComponent(report.url)}`;
  if (platform !== detected) link += `&platform=${platform}`;

  const paragraphs = [
    `Hi ${cleanName(options.recipientName) ?? 'there'},`,
    `I ran ${host} through Botside, a free tool that fetches a page the way an AI crawler does, without running JavaScript, and checks what it receives.`,
    scoreSentence(report),
    standingOut(
      fixList,
      report.score,
      sections.notAssessed.filter(isKnownCheck).length,
    ),
  ];
  const google = googleSentence(sections.google);
  if (google !== null) paragraphs.push(google);
  paragraphs.push(
    `The full report shows the evidence behind each point and has copy-paste fixes for ${platformName(platform)}:\n${link}`,
    'These checks cover what can be verified from outside: whether crawlers are let in, and whether the content is in the HTML they receive. They do not promise that an AI assistant will mention the site.',
    cleanName(options.senderName) ?? '[Your name]',
  );
  return {
    subject: `${SUBJECT_START}${subjectName}`,
    body: `${paragraphs.join('\n\n')}\n`,
  };
}

/** The scanned host when `safeOrigin` keeps it, else "your site". */
function siteHost(report: AuditReport): string {
  const origin = safeOrigin(report);
  return origin === PLACEHOLDER_ORIGIN ? 'your site' : new URL(origin).host;
}

function scoreSentence(report: AuditReport): string {
  const { score, assessed, total } = report.score;
  if (!report.score.assessable || score === null) {
    return 'It could not be scored, because too little of the page could be read from outside.';
  }
  return `It scored ${score} out of 100 for reach and readability; ${assessed} of ${total} checks could be assessed.`;
}

/**
 * The fix list in short. Empty beside a score, it says nothing needs fixing; empty with no
 * score, it says that is no clean result, and how many checks the report lists as not
 * assessed (`unassessed`, the report's own section, so the two counts agree).
 */
function standingOut(
  fixList: readonly CheckResult[],
  score: AuditReport['score'],
  unassessed: number,
): string {
  if (fixList.length === 0) {
    if (score.assessable && score.score !== null) {
      return 'Nothing in the checks that count toward the score needs fixing.';
    }
    const found =
      'The scored checks that could be completed found nothing to fix.';
    return unassessed > 0
      ? `${found} That is not a clean result: ${countText(unassessed, 'check')} could not be assessed.`
      : found;
  }
  const lines = fixList
    .slice(0, LISTED_CHECKS)
    .map(
      (check) =>
        `- ${getCheck(check.id).title}: ${check.status === 'fail' ? 'failed' : 'needs attention'}`,
    );
  if (fixList.length > LISTED_CHECKS) {
    lines.push(`- and ${fixList.length - LISTED_CHECKS} more`);
  }
  return `What stood out:\n${lines.join('\n')}`;
}

/**
 * One sentence for the most serious Google finding: merchant-listing gaps, then missing
 * recommended product properties, then other structured data; null when nothing failed
 * or warned.
 */
function googleSentence(google: readonly CheckResult[]): string | null {
  const flagged = (id: CheckId) =>
    google.some(
      (check) =>
        check.id === id && (check.status === 'fail' || check.status === 'warn'),
    );
  if (flagged('google.product-listing')) {
    return "Its product data also has gaps against Google's rules for merchant listings.";
  }
  if (flagged('google.product-recommended')) {
    return 'Its product data also lacks some properties Google recommends for merchant listings.';
  }
  if (flagged('google.organization') || flagged('google.jsonld-valid')) {
    return "Some of its structured data also falls short of Google's guidelines.";
  }
  return null;
}

function isKnownCheck(check: CheckResult): boolean {
  return (CHECK_IDS as readonly string[]).includes(check.id);
}

/** A name the sender typed, on one line and cut at 80 characters; null when blank. */
function cleanName(name: string | undefined): string | null {
  if (name === undefined) return null;
  const line = Array.from(name.replace(NAME_SPACE, ' ').trim())
    .slice(0, MAX_NAME_CHARS)
    .join('')
    .trimEnd();
  return line === '' ? null : line;
}
