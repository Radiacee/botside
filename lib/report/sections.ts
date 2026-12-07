import { getCheck } from '../audit/registry';
import { WEIGHT_VALUES } from '../config';
import { CHECK_IDS, FIX_IDS, type CheckId, type FixId } from '../ids';
import type {
  AuditReport,
  CheckResult,
  ReportSections,
  Status,
} from '../types';

// Where a check goes by its status, when it is outside the Google group and the platform
// does not handle it.
const SECTION_BY_STATUS: Readonly<Record<Status, keyof ReportSections>> = {
  fail: 'fixList',
  warn: 'fixList',
  info: 'optional',
  pass: 'passed',
  unknown: 'notAssessed',
  na: 'notApplicable',
};

/**
 * The report's sections (spec §5.2). Each check lands in exactly one list, by the first rule
 * that fits: the Google group; handled by the platform; failed or warned (the fix list);
 * `info` (optional); `pass`; `unknown` (not assessed); `na` (not applicable). The fix list
 * puts the heaviest weight first, then a failure before a warning, then `CHECK_IDS` order;
 * every other list is in `CHECK_IDS` order. The lists hold the report's own checks: nothing
 * is copied or changed.
 */
export function reportSections(
  report: Pick<AuditReport, 'checks'>,
): ReportSections {
  const sections: ReportSections = {
    fixList: [],
    google: [],
    handled: [],
    optional: [],
    passed: [],
    notAssessed: [],
    notApplicable: [],
  };
  for (const check of report.checks.toSorted(byCheckOrder)) {
    sections[sectionOf(check)].push(check);
  }
  sections.fixList.sort(byImportance);
  return sections;
}

function sectionOf(check: CheckResult): keyof ReportSections {
  if (check.group === 'google') return 'google';
  if (check.handledByPlatform === true) return 'handled';
  return SECTION_BY_STATUS[check.status];
}

function byImportance(a: CheckResult, b: CheckResult): number {
  return (
    WEIGHT_VALUES[b.weight] - WEIGHT_VALUES[a.weight] ||
    failedFirst(a) - failedFirst(b) ||
    byCheckOrder(a, b)
  );
}

function failedFirst(check: CheckResult): number {
  return check.status === 'fail' ? 0 : 1;
}

function byCheckOrder(a: CheckResult, b: CheckResult): number {
  return CHECK_IDS.indexOf(a.id) - CHECK_IDS.indexOf(b.id);
}

const STATUSES = Object.keys(SECTION_BY_STATUS) as Status[];
const PAGES: readonly NonNullable<CheckResult['page']>[] = [
  'input',
  'sample-product',
  'site',
];

/**
 * The report's checks that Botside defines, safe to give to reportSections and fixesForReport: one per id, in the
 * report's order. id, group, title, evidence and weight are the definition's; a status outside the six reads
 * 'unknown'; page, handledByPlatform and fixIds are kept only where they are valid; summary and details stay the
 * report's own (a summary that is not a string reads '', and details that are not an array are left out).
 */
export function knownChecks(
  report: Pick<AuditReport, 'checks'>,
): CheckResult[] {
  const checks: unknown = report.checks;
  if (!Array.isArray(checks)) return [];
  const seen = new Set<CheckId>();
  const known: CheckResult[] = [];
  for (const value of checks as unknown[]) {
    if (typeof value !== 'object' || value === null) continue;
    const check = value as Record<string, unknown>;
    const id = check.id;
    if (!isOneOf(CHECK_IDS, id) || seen.has(id)) continue;
    seen.add(id);
    known.push(knownCheck(id, check));
  }
  return known;
}

function knownCheck(id: CheckId, check: Record<string, unknown>): CheckResult {
  const { group, title, evidence, weight } = getCheck(id);
  const { status, summary, details, page, handledByPlatform, fixIds } = check;
  return {
    id,
    group,
    title,
    evidence: { ...evidence, sourceIds: [...evidence.sourceIds] },
    weight,
    status: isOneOf(STATUSES, status) ? status : 'unknown',
    summary: typeof summary === 'string' ? summary : '',
    ...(Array.isArray(details)
      ? { details: details as NonNullable<CheckResult['details']> }
      : {}),
    ...(isOneOf(PAGES, page) ? { page } : {}),
    ...(typeof handledByPlatform === 'boolean' ? { handledByPlatform } : {}),
    ...(Array.isArray(fixIds)
      ? { fixIds: (fixIds as unknown[]).filter(isFixId) }
      : {}),
  };
}

function isFixId(value: unknown): value is FixId {
  return isOneOf(FIX_IDS, value);
}

function isOneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return (values as readonly unknown[]).includes(value);
}
