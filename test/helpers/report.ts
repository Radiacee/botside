import { runChecks } from '@/lib/audit/run-audit';
import { scoreChecks } from '@/lib/audit/score';
import type { CheckId } from '@/lib/ids';
import { buildReport } from '@/lib/report/build-report';
import type {
  AuditReport,
  CheckOutcome,
  CheckResult,
  FixContext,
  Snapshot,
} from '@/lib/types';
import { HOSTILE, hostileContext } from './fix-context';
import { type DeepPartial, makeSnapshot } from './snapshot';

// The fields a check may lack, which a check patch removes when it gives them as undefined.
const OPTIONAL_FIELDS = [
  'details',
  'page',
  'handledByPlatform',
  'fixIds',
  'data',
] as const satisfies readonly (keyof CheckOutcome)[];
type OptionalField = (typeof OPTIONAL_FIELDS)[number];

/**
 * A real report: `makeSnapshot(patch.snapshot)` (the healthy page by default), every check,
 * the score and `buildReport` with no region. The patches then change a structured clone of
 * it, so the result is plain data that shares nothing with its inputs, patches included:
 * - a check patch is merged over that check's result field by field; a field given as
 *   undefined is removed (so `fixIds: undefined` removes the check's fixes), except `status`
 *   and `summary`, which every check has;
 * - the fix-context patch is merged as `makeSnapshot` merges: objects key by key, while
 *   arrays, primitives and null replace and undefined is ignored. A partial `product` over a
 *   context without one is completed with empty lists.
 * The default report offers three fixes: `content-signals` (`reach.content-signals`, info),
 * `organization-jsonld` (`google.organization`, warn) and `agents-files`
 * (`agents.discovery-files`, info).
 */
export function makeReport(
  patch: {
    checks?: Partial<Record<CheckId, Partial<CheckOutcome>>>; // merged over the check's result; `fixIds: undefined` removes them
    fixContext?: DeepPartial<FixContext>;
    snapshot?: DeepPartial<Snapshot>; // passed to makeSnapshot() before the checks run
  } = {},
): AuditReport {
  const snapshot = makeSnapshot(patch.snapshot);
  const results = runChecks(snapshot);
  const report = structuredClone(
    buildReport(snapshot, results, scoreChecks(results), { region: null }),
  );
  for (const check of report.checks) {
    const outcome = patch.checks?.[check.id];
    if (outcome !== undefined) patchCheck(check, structuredClone(outcome));
  }
  if (patch.fixContext !== undefined) {
    report.fixContext = merged(
      report.fixContext,
      structuredClone(patch.fixContext),
    ) as FixContext;
  }
  return report;
}

// The fields of a fix context that are closed lists, not text from the site.
const CLOSED_CONTEXT_FIELDS = new Set([
  'platform',
  'siteType',
  'pageType',
  'seoPlugin',
]);

/** A report with `text` (default HOSTILE) in every string a scanned site can reach, and nothing else changed. */
export function hostileReport(text: string = HOSTILE): AuditReport {
  const report = makeReport({
    checks: {
      'reach.sitemap': { status: 'warn' },
      'read.raw-text': { status: 'fail' },
      'reach.fetch': { status: 'unknown' },
    },
    fixContext: hostileContext(),
  });
  for (const check of report.checks) {
    check.summary = text;
    check.details = Array.from({ length: 15 }, () => ({
      label: text,
      value: text,
    }));
  }
  report.botView.excerpt = text;
  report.samplePage = text;
  report.detection.theme = text;
  report.detection.signals = [text];
  for (const fetch of report.fetches) fetch.url = text;
  report.fixContext = withText(report.fixContext, text) as FixContext;
  return report;
}

// Every string, and every member of a string array, of the value as `text`, except the
// closed fields of a fix context.
function withText(value: unknown, text: string, key?: string): unknown {
  if (key !== undefined && CLOSED_CONTEXT_FIELDS.has(key)) return value;
  if (typeof value === 'string') return text;
  if (Array.isArray(value)) return value.map((item) => withText(item, text));
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, child]) => [
        name,
        withText(child, text, name),
      ]),
    );
  }
  return value;
}

function patchCheck(check: CheckResult, outcome: Partial<CheckOutcome>): void {
  for (const [field, value] of Object.entries(outcome)) {
    if (value !== undefined) Object.assign(check, { [field]: value });
    else if (isOptionalField(field)) delete check[field];
  }
}

function isOptionalField(field: string): field is OptionalField {
  return (OPTIONAL_FIELDS as readonly string[]).includes(field);
}

function merged(base: unknown, patch: unknown, key?: string): unknown {
  if (patch === undefined) return base;
  if (!isPlainObject(patch)) return patch;
  const target = isPlainObject(base) ? base : blankFor(key);
  const result: Record<string, unknown> = { ...target };
  for (const [name, value] of Object.entries(patch)) {
    result[name] = merged(target[name], value, name);
  }
  return result;
}

// `product` is the only field of a fix context that may be null and holds an object. Any
// other partial object without a complete one under it is refused, not left incomplete.
function blankFor(key: string | undefined): Record<string, unknown> {
  if (key === 'product') return { missingRequired: [], missingRecommended: [] };
  throw new Error(`No default to complete the partial "${key}" override`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
