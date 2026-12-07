import { PRODUCT_FACT_LABELS, type ProductFact } from '../audit/facts';
import { notAssessableCode, type NotAssessableCode } from '../audit/score';
import { fixesForReport } from '../fixes/registry';
import { PLATFORMS, type CheckId, type FixId, type Platform } from '../ids';
import { PRODUCT_PROPERTY_LABELS } from '../report/labels';
import { knownChecks, reportSections } from '../report/sections';
import type {
  AuditReport,
  CheckResult,
  FactState,
  PageType,
  ReportSections,
  SiteType,
  Status,
} from '../types';

export type SectionId = keyof ReportSections;

/** A check as the summary sees it: its id, its status and where it was checked. */
export interface ExplainCheck {
  id: CheckId;
  status: Status;
  onSampledProductPage: boolean;
}

/**
 * What the summary is written from (rule A4): enums, numbers, booleans and ids from closed
 * lists, and no text of the scanned site, no URL and no host.
 */
export interface ExplainFacts {
  platform: Platform;
  platformDetected: boolean; // false: no platform signals, plain HTML assumed
  siteType: SiteType;
  pageType: PageType;
  score:
    | {
        assessable: true;
        score: number;
        reach: number | null;
        read: number | null;
        capped: boolean;
      }
    | { assessable: false; reason: NotAssessableCode };
  assessed: number;
  total: number;
  sections: Record<SectionId, ExplainCheck[]>; // each list in the order reportSections gives
  productFacts: { fact: ProductFact; state: FactState }[];
  fixes: FixId[]; // the fixes the report offers, in its order
  missingRequired: string[]; // keys of PRODUCT_PROPERTY_LABELS only
  missingRecommended: string[];
}

const SITE_TYPES: readonly SiteType[] = ['store', 'site'];
const PAGE_TYPES: readonly PageType[] = ['product', 'home', 'other'];
const FACT_STATES: readonly FactState[] = [
  'found',
  'jsonld-only',
  'missing',
  'unknown',
];
const DETECTED: readonly string[] = ['high', 'medium'];
const PRODUCT_FACTS = Object.keys(PRODUCT_FACT_LABELS) as ProductFact[];

/**
 * The facts of a report that the summary may see. Every value is checked against its closed
 * list: a value outside it is left out or replaced by the list's neutral member (`html`,
 * `site`, `other`, `unknown`), never passed on. The checks are those of `knownChecks`, and
 * the sections and fixes are asked about the report with those checks.
 */
export function explainFacts(report: AuditReport): ExplainFacts {
  const source = report as unknown as Partial<Record<string, unknown>>;
  const detection = record(source.detection);
  const platform = oneOf(PLATFORMS, detection.platform);
  const checks = knownChecks({ checks: source.checks as CheckResult[] });
  const sections = reportSections({ checks });
  const score = record(source.score);
  const product = record(record(source.fixContext).product);
  return {
    platform: platform ?? 'html',
    platformDetected:
      platform !== null && oneOf(DETECTED, detection.confidence) !== null,
    siteType: oneOf(SITE_TYPES, source.siteType) ?? 'site',
    pageType: oneOf(PAGE_TYPES, source.pageType) ?? 'other',
    score: scoreOf(score),
    assessed: count(score.assessed),
    total: count(score.total),
    sections: {
      fixList: sections.fixList.map(explainCheck),
      google: sections.google.map(explainCheck),
      handled: sections.handled.map(explainCheck),
      optional: sections.optional.map(explainCheck),
      passed: sections.passed.map(explainCheck),
      notAssessed: sections.notAssessed.map(explainCheck),
      notApplicable: sections.notApplicable.map(explainCheck),
    },
    productFacts: productFactsOf(record(source.botView).facts),
    fixes: fixesForReport({ ...report, checks }).map(({ fix }) => fix.id),
    missingRequired: propertyKeys(product.missingRequired),
    missingRecommended: propertyKeys(product.missingRecommended),
  };
}

function explainCheck(check: CheckResult): ExplainCheck {
  return {
    id: check.id,
    status: check.status,
    onSampledProductPage: check.page === 'sample-product',
  };
}

function scoreOf(score: Record<string, unknown>): ExplainFacts['score'] {
  if (score.assessable === true) {
    const value = percent(score.score);
    if (value !== null) {
      const groups = record(score.groups);
      return {
        assessable: true,
        score: value,
        reach: percent(groups.reach),
        read: percent(groups.read),
        capped: score.capped === true,
      };
    }
  }
  const reason = typeof score.reason === 'string' ? score.reason : null;
  return { assessable: false, reason: notAssessableCode(reason) ?? 'other' };
}

/** A whole number from 0 to 100, or null for a value that is not a finite number. */
function percent(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** A whole number of at least 0; 0 for a value that is not a finite number. */
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function productFactsOf(value: unknown): ExplainFacts['productFacts'] {
  if (!Array.isArray(value)) return [];
  const facts: ExplainFacts['productFacts'] = [];
  for (const item of value as unknown[]) {
    const { label, state } = record(item);
    const fact = PRODUCT_FACTS.find(
      (key) => PRODUCT_FACT_LABELS[key] === label,
    );
    const known = oneOf(FACT_STATES, state);
    if (fact === undefined || known === null) continue;
    if (facts.some((entry) => entry.fact === fact)) continue;
    facts.push({ fact, state: known });
  }
  return facts;
}

/** The members of the list that are keys of PRODUCT_PROPERTY_LABELS, each once, in order. */
function propertyKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const keys = (value as unknown[]).filter(
    (key): key is string =>
      typeof key === 'string' && Object.hasOwn(PRODUCT_PROPERTY_LABELS, key),
  );
  return [...new Set(keys)];
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function oneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): T | null {
  return (values as readonly unknown[]).includes(value) ? (value as T) : null;
}
