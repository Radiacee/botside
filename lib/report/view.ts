import { AUTHOR } from '../config';
import { PLATFORM_MANAGED } from '../data/platform-managed';
import { POLICY } from '../data/policy-facts';
import { SOURCES } from '../data/sources';
import { fixesForReport } from '../fixes/registry';
import { platformName } from '../fixes/vocabulary';
import { highlight as defaultHighlight } from '../highlight';
import {
  PLATFORMS,
  type CheckId,
  type FetchId,
  type Platform,
  type SourceId,
} from '../ids';
import { logFailure } from '../log';
import {
  checkPath,
  exportPath,
  reportPath,
  safeHref,
  samplePath,
  type SampleSlug,
} from '../pages';
import type {
  AuditReport,
  CheckResult,
  FetchErrorCode,
  FetchSummary,
  Fix,
  ScoreResult,
} from '../types';
import { clientEmail } from './client-email';
import {
  CONFIDENCE_LABELS,
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  FACT_STATE_LABELS,
  FETCH_FAILURE_LABELS,
  FETCH_LABELS,
  SAMPLE_NOT_USED_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  anchorFor,
  formatBytes,
  formatMs,
  formatScannedAt,
  propertyLabel,
  waitText,
  weightNote,
} from './labels';
import { reportSections } from './sections';
import { snippetView, type Highlighter } from './snippet-view';
import type {
  CheckView,
  FetchRowView,
  FixView,
  PlatformTab,
  ReportView,
  ScoreView,
  SnippetLang,
  SourceView,
} from './view-types';

export interface ReportViewOptions {
  mode: 'live' | 'sample';
  platform: Platform | null; // the platform asked for; null: the detected one
  tabHref: (platform: Platform, isDetected: boolean) => string; // where a platform's tab leads, without a fragment
  siteUrl: string;
  rescanWaitSeconds?: number | null;
  highlight?: (code: string, lang: SnippetLang) => Promise<string>; // default: lib/highlight.ts (U5 binds the caller)
}

// What each status of `google.product-listing` says about merchant listings.
const VERDICTS: Readonly<
  Record<
    'pass' | 'fail' | 'na',
    Pick<ReportView['googleVerdict'], 'state' | 'label'>
  >
> = {
  pass: {
    state: 'eligible',
    label:
      'Eligible for Google merchant listings: every required property is present.',
  },
  fail: {
    state: 'not-eligible',
    label: 'Not eligible for Google merchant listings yet.',
  },
  na: {
    state: 'not-applicable',
    label: 'Merchant listings apply to product pages.',
  },
};
const NOT_ASSESSED: Pick<ReportView['googleVerdict'], 'state' | 'label'> = {
  state: 'not-assessed',
  label: 'Could not be assessed.',
};
const APPLIES_TO: Readonly<
  Partial<Record<NonNullable<CheckResult['page']>, string>>
> = {
  'sample-product': 'Checked on the sampled product page.',
  site: 'Checked for the whole site.',
};
const MAX_SIGNALS = 8;
// The fetch failures that end a row before or after its request. With `ms === 0` no request
// was sent and the row is skipped (fact V24, decision 20, `notRequested` in
// lib/audit/facts.ts); with `ms > 0` the request was sent, so the row failed and keeps its time.
const SKIPPED_CODES: ReadonlySet<FetchSummary['code']> = new Set([
  'robots-disallowed',
  'budget-exceeded',
]);
// What those codes say about a request that was sent.
const SENT_LABELS: Partial<Record<FetchErrorCode, string>> = {
  'robots-disallowed': 'stopped: a redirect led where robots.txt disallows',
  'budget-exceeded': 'cut short: the scan ran out of time',
};

/**
 * The report page's view of a report: plain JSON, every label resolved, every fix's snippet
 * for the shown platform highlighted (all of them in one `Promise.all`). An unexpected throw
 * is logged as `view-failed` and the view is built again without fixes. It rejects only when
 * that second build throws too, which takes a structurally broken report; the second throw is
 * logged as `view-failed` as well, and the report page shows a refusal in its place.
 */
export async function buildReportView(
  report: AuditReport,
  options: ReportViewOptions,
): Promise<ReportView> {
  try {
    return await build(report, options, true);
  } catch (error) {
    logFailure('view-failed', error);
    try {
      return await build(report, options, false);
    } catch (again) {
      logFailure('view-failed', again);
      throw again;
    }
  }
}

/** One row of the fetch log: waiting, not needed, answered, skipped (never sent) or failed. */
export function fetchRowView(
  id: FetchId,
  summary: FetchSummary | null | 'pending',
): FetchRowView {
  const use =
    summary === null || summary === 'pending' ? undefined : summary.use;
  const label =
    use === undefined
      ? FETCH_LABELS[id]
      : `${FETCH_LABELS[id]} (${SAMPLE_NOT_USED_LABELS[use]})`;
  const row = { id, label, time: null, size: null };
  if (summary === 'pending') {
    return { ...row, state: 'pending', url: null, outcome: 'waiting' };
  }
  if (summary === null) {
    return {
      ...row,
      state: 'skipped',
      url: null,
      outcome: 'not needed for this site',
    };
  }
  const { url, status, code, ms, bytes } = summary;
  const size = bytes === null ? null : formatBytes(bytes);
  if (code === null) {
    return {
      ...row,
      state: 'done',
      url,
      outcome: status === null ? 'answered' : `HTTP ${status}`,
      time: formatMs(ms),
      size,
    };
  }
  if (SKIPPED_CODES.has(code) && ms === 0) {
    return {
      ...row,
      state: 'skipped',
      url,
      outcome: FETCH_FAILURE_LABELS[code],
    };
  }
  const failure = SENT_LABELS[code] ?? FETCH_FAILURE_LABELS[code];
  return {
    ...row,
    state: 'failed',
    url,
    outcome: status === null ? failure : `${failure} (HTTP ${status})`,
    time: formatMs(ms),
    size,
  };
}

/** Tabs of a live report: `?platform=` for every platform but the detected one. */
export function liveTabHref(url: string): ReportViewOptions['tabHref'] {
  return (platform, isDetected) =>
    reportPath(url, { platform: isDetected ? null : platform });
}

/** Tabs of a sample report: a path segment for every platform but the detected one. */
export function sampleTabHref(slug: SampleSlug): ReportViewOptions['tabHref'] {
  return (platform, isDetected) =>
    samplePath(slug, isDetected ? null : platform);
}

async function build(
  report: AuditReport,
  options: ReportViewOptions,
  withFixes: boolean,
): Promise<ReportView> {
  const detected = report.detection.platform;
  const shown = options.platform ?? detected;
  const overridden = shown !== detected;
  const highlightFn: Highlighter = options.highlight ?? defaultHighlight;
  const tab = (platform: Platform, hash = ''): PlatformTab => ({
    platform,
    label: platformName(platform),
    href: options.tabHref(platform, platform === detected) + hash,
    current: platform === shown,
    detected: platform === detected,
  });

  // Each fix is printed under the first check that offers it; the others refer to it.
  const offered = withFixes ? fixesForReport(report) : [];
  const fixViews = await Promise.all(
    offered.map(({ fix }) => fixView(fix, shown, tab, highlightFn)),
  );
  const printed = new Map<CheckId, FixView[]>();
  const refs = new Map<CheckId, FixView[]>();
  offered.forEach(({ checkIds }, index) => {
    const [first, ...others] = checkIds;
    if (first === undefined) return;
    push(printed, first, fixViews[index]);
    for (const id of others) push(refs, id, fixViews[index]);
  });

  const checkView = (check: CheckResult): CheckView => ({
    id: check.id,
    anchor: anchorFor('check', check.id),
    title: check.title,
    status: check.status,
    statusLabel: STATUS_LABELS[check.status],
    evidence: {
      level: check.evidence.level,
      label: EVIDENCE_LABELS[check.evidence.level],
      scope: check.evidence.scope,
    },
    weightNote: weightNote(check.group, check.weight),
    summary: check.summary,
    details: (check.details ?? []).map(({ label, value, status }) =>
      status === undefined ? { label, value } : { label, value, status },
    ),
    appliesTo:
      check.page === undefined ? null : (APPLIES_TO[check.page] ?? null),
    sources: check.evidence.sourceIds.flatMap(sourceView),
    docsHref: checkPath(check.id),
    managedNote:
      check.handledByPlatform === true
        ? (PLATFORM_MANAGED[detected].find((item) => item.checkId === check.id)
            ?.note ?? null)
        : null,
    fixes: printed.get(check.id) ?? [],
    fixRefs: (refs.get(check.id) ?? []).map(({ title, anchor }) => ({
      title,
      anchor,
    })),
  });

  const sections = reportSections(report);
  const live = options.mode === 'live';
  const asked = overridden ? shown : null;
  const wait = options.rescanWaitSeconds ?? 0;
  return {
    mode: options.mode,
    url: report.url,
    href: safeHref(report.url),
    host: report.host,
    scannedAt: formatScannedAt(report.fetchedAt),
    region: report.region,
    platform: {
      detected,
      detectedName: platformName(detected),
      confidence: CONFIDENCE_LABELS[report.detection.confidence],
      signals: report.detection.signals.slice(0, MAX_SIGNALS),
      shown,
      shownName: platformName(shown),
      overridden,
      undetected: report.detection.confidence === 'low',
    },
    tabs: PLATFORMS.map((platform) => tab(platform)),
    samplePage:
      report.samplePage === null
        ? null
        : { url: report.samplePage, href: safeHref(report.samplePage) },
    score: scoreView(report.score),
    botView: {
      excerpt: report.botView.excerpt,
      truncated: report.botView.truncated,
      wordCount: report.botView.wordCount,
      size: formatBytes(report.botView.htmlBytes),
      facts: report.botView.facts.map(({ label, state }) => ({
        label,
        state,
        stateLabel: FACT_STATE_LABELS[state],
      })),
    },
    fixList: sections.fixList.map(checkView),
    google: sections.google.map(checkView),
    handled: sections.handled.map(checkView),
    optional: sections.optional.map(checkView),
    passed: sections.passed.map(checkView),
    notAssessed: sections.notAssessed.map(checkView),
    notApplicable: sections.notApplicable.map(checkView),
    googleVerdict: googleVerdict(report),
    fetches: report.fetches.map((summary) => fetchRowView(summary.id, summary)),
    actions: {
      rescan: live ? { url: report.url, platform: asked } : null,
      rescanWait:
        live && wait > 0 ? `You can re-scan in ${waitText(wait)}.` : null,
      markdownHref: live ? exportPath(report.url, asked) : null,
      email: live
        ? clientEmail(report, { platform: shown, siteUrl: options.siteUrl })
        : null,
    },
    hire: { url: AUTHOR.hireUrl, name: AUTHOR.name },
  };
}

async function fixView(
  fix: Fix,
  shown: Platform,
  tab: (platform: Platform, hash?: string) => PlatformTab,
  highlightFn: Highlighter,
): Promise<FixView> {
  const anchor = anchorFor('fix', fix.id);
  const snippet = fix.snippets[shown];
  return {
    id: fix.id,
    anchor,
    title: fix.title,
    effort: EFFORT_LABELS[fix.effort],
    role: ROLE_LABELS[fix.role],
    why: fix.why,
    platformName: platformName(shown),
    snippet:
      snippet === undefined
        ? null
        : await snippetView(snippet, shown, highlightFn),
    tabs: PLATFORMS.filter(
      (platform) => fix.snippets[platform] !== undefined,
    ).map((platform) => tab(platform, `#${anchor}`)),
  };
}

function scoreView(score: ScoreResult): ScoreView {
  const { assessed, total } = score;
  if (!score.assessable || score.score === null) {
    return {
      assessable: false,
      reason: score.reason ?? 'The score could not be calculated.',
      assessed,
      total,
    };
  }
  return {
    assessable: true,
    score: score.score,
    reach: score.groups.reach,
    read: score.groups.read,
    capNote: score.capped
      ? `A failed critical check caps the score at ${POLICY.criticalCap}.`
      : null,
    assessed,
    total,
  };
}

function googleVerdict(report: AuditReport): ReportView['googleVerdict'] {
  const status = report.checks.find(
    (check) => check.id === 'google.product-listing',
  )?.status;
  const verdict =
    status === 'pass' || status === 'fail' || status === 'na'
      ? VERDICTS[status]
      : NOT_ASSESSED;
  const product = report.fixContext.product;
  return {
    ...verdict,
    missingRequired: (product?.missingRequired ?? []).map((name) =>
      propertyLabel(name),
    ),
    missingRecommended: (product?.missingRecommended ?? []).map((name) =>
      propertyLabel(name),
    ),
  };
}

function sourceView(id: SourceId): SourceView[] {
  if (!Object.hasOwn(SOURCES, id)) return [];
  const { title, publisher, url, confidence } = SOURCES[id];
  return [{ id, title, publisher, url, searchLevel: confidence === 'search' }];
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}
