import { WEIGHT_VALUES } from '../config';
import { CHECK_IDS } from '../ids';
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
