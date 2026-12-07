import { PRODUCT_FACT_LABELS, type ProductFact } from '../audit/facts';
import { getCheck } from '../audit/registry';
import { notAssessableCode } from '../audit/score';
import { clip } from '../audit/wording';
import { MCP } from '../config';
import { FIX_META } from '../fixes/meta';
import { fixesForReport } from '../fixes/registry';
import { platformName } from '../fixes/vocabulary';
import { CHECK_IDS, PLATFORMS, type CheckId } from '../ids';
import { checkPath, reportPath, safeHref } from '../pages';
import { knownChecks, reportSections } from '../report/sections';
import type { AuditReport, CheckResult, ReportSections } from '../types';
import {
  CONFIDENCES,
  FACT_STATES,
  PRODUCT_FACTS,
  STATUSES,
  UNTRUSTED_NOTICE,
  type AuditDigest,
} from './spec';

/*
 * The result of audit_site: a report as data for an agent (the trust boundary of rule A2).
 * Ids, statuses and numbers are read from the report and checked against their closed lists;
 * every title and label is Botside's own, looked up by id in the registries. Text a scanned
 * site can reach is only under keys named `untrusted`, clipped to one line, and the bot view's
 * excerpt is never given. Pure, and it holds up against a report that has been tampered with:
 * a value outside its list is dropped or replaced by the list's neutral member.
 */

type DigestCheck = AuditDigest['checks'][number];
type DigestSection = DigestCheck['section'];
type DigestDetail = DigestCheck['untrusted']['details'][number];

const SECTION_NAMES: Readonly<Record<keyof ReportSections, DigestSection>> = {
  fixList: 'fix-list',
  google: 'google',
  handled: 'handled',
  optional: 'optional',
  passed: 'passed',
  notAssessed: 'not-assessed',
  notApplicable: 'not-applicable',
};

// The sections whose checks show their details: the ones a reader acts on or asks about.
const SECTIONS_WITH_DETAILS: ReadonlySet<DigestSection> = new Set([
  'fix-list',
  'google',
  'not-assessed',
]);

const SUMMARY_CHARS = 300;
const DETAIL_CHARS = 200;

export function auditDigest(
  report: AuditReport,
  options: { site: string; cache: 'hit' | 'miss' },
): AuditDigest {
  const { site, cache } = options;
  const url = typeof report.url === 'string' ? report.url : '';
  const checks = knownChecks(report);
  const known: AuditReport = { ...report, checks };
  const sections = sectionsOf(known);
  const byId = new Map(checks.map((check) => [check.id, check]));
  const detected = oneOf(PLATFORMS, report.detection?.platform, 'html');
  const sample: unknown = report.samplePage;

  return {
    notice: UNTRUSTED_NOTICE,
    url,
    reportUrl: site + reportPath(url),
    cache,
    scannedAt: isoTime(report.fetchedAt),
    platform: {
      detected,
      name: platformName(detected),
      confidence: oneOf(CONFIDENCES, report.detection?.confidence, 'low'),
    },
    page: {
      siteType: oneOf(['store', 'site'] as const, report.siteType, 'site'),
      pageType: oneOf(
        ['product', 'home', 'other'] as const,
        report.pageType,
        'other',
      ),
      productChecksOnSampledPage: sample !== null && sample !== undefined,
    },
    score: scoreOf(report.score),
    botView: botViewOf(report.botView),
    checks: CHECK_IDS.flatMap((id) => {
      const check = byId.get(id);
      const section = sections.get(id);
      return check === undefined || section === undefined
        ? []
        : [checkOf(check, section, site)];
    }),
    fixes: fixesForReport(known).map(({ fix, checkIds }) => ({
      id: fix.id,
      title: FIX_META[fix.id].title,
      effort: FIX_META[fix.id].effort,
      role: FIX_META[fix.id].role,
      why: FIX_META[fix.id].why,
      checkIds: [...checkIds],
      platforms: PLATFORMS.filter(
        (platform) => fix.snippets[platform] !== undefined,
      ),
    })),
    untrusted: {
      sampledProductPage: typeof sample === 'string' ? safeHref(sample) : null,
    },
  };
}

function sectionsOf(report: AuditReport): Map<CheckId, DigestSection> {
  const sections = new Map<CheckId, DigestSection>();
  const lists = reportSections(report);
  for (const key of Object.keys(SECTION_NAMES) as (keyof ReportSections)[]) {
    for (const check of lists[key]) sections.set(check.id, SECTION_NAMES[key]);
  }
  return sections;
}

function checkOf(
  check: CheckResult,
  section: DigestSection,
  site: string,
): DigestCheck {
  const definition = getCheck(check.id);
  const details = detailsOf(check.details);
  const shown = SECTIONS_WITH_DETAILS.has(section)
    ? details.slice(0, MCP.maxDetailsPerCheck)
    : [];
  return {
    id: check.id,
    title: definition.title,
    group: definition.group,
    status: check.status,
    section,
    evidence: {
      level: definition.evidence.level,
      scope: definition.evidence.scope,
    },
    weight: definition.weight,
    handledByPlatform: check.handledByPlatform === true,
    fixIds: [...(check.fixIds ?? [])],
    docsUrl: site + checkPath(check.id),
    untrusted: {
      summary: clip(check.summary, SUMMARY_CHARS),
      details: shown,
      detailsOmitted: details.length - shown.length,
    },
  };
}

/**
 * A check's details as the digest gives them. `knownChecks` keeps a report's details as they
 * are, so each entry is checked here: one that is not an object with a string label and value
 * is dropped, and a status outside the six reads null.
 */
function detailsOf(details: unknown): DigestDetail[] {
  if (!Array.isArray(details)) return [];
  const kept: DigestDetail[] = [];
  for (const entry of details as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { label, value, status } = entry as Record<string, unknown>;
    if (typeof label !== 'string' || typeof value !== 'string') continue;
    kept.push({
      label: clip(label, DETAIL_CHARS),
      value: clip(value, DETAIL_CHARS),
      status: oneOf(STATUSES, status, null),
    });
  }
  return kept;
}

function scoreOf(
  score: AuditReport['score'] | undefined,
): AuditDigest['score'] {
  const assessable = score?.assessable === true;
  const reason: unknown = score?.reason;
  return {
    assessable,
    score: percent(score?.score),
    reach: percent(score?.groups?.reach),
    read: percent(score?.groups?.read),
    capped: score?.capped === true,
    notAssessable: assessable
      ? null
      : (notAssessableCode(typeof reason === 'string' ? reason : null) ??
        'other'),
    assessed: percent(score?.assessed) ?? 0,
    total: percent(score?.total) ?? 0,
  };
}

function botViewOf(
  botView: AuditReport['botView'] | undefined,
): AuditDigest['botView'] {
  const facts: unknown = botView?.facts;
  const productFacts: AuditDigest['botView']['productFacts'] = [];
  const seen = new Set<ProductFact>();
  for (const entry of Array.isArray(facts) ? (facts as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { label, state } = entry as Record<string, unknown>;
    const fact = PRODUCT_FACTS.find(
      (key) => PRODUCT_FACT_LABELS[key] === label,
    );
    const known = oneOf(FACT_STATES, state, null);
    if (fact === undefined || known === null || seen.has(fact)) continue;
    seen.add(fact);
    productFacts.push({ fact, state: known });
  }
  return {
    wordCount: count(botView?.wordCount),
    htmlBytes: count(botView?.htmlBytes),
    productFacts,
  };
}

/** The value when it is one of `values`, else `fallback`. */
function oneOf<T extends string, F>(
  values: readonly T[],
  value: unknown,
  fallback: F,
): T | F {
  return (values as readonly unknown[]).includes(value)
    ? (value as T)
    : fallback;
}

/** A number of the score, rounded and kept inside 0 to 100; null for anything else. */
function percent(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** A count, rounded and not below zero; 0 for anything else. */
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function isoTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}
