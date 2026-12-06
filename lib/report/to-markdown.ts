import { EXPORT, AUTHOR, THRESHOLDS } from '../config';
import { SOURCES } from '../data/sources';
import { fence, mdText } from '../fixes/escape';
import { fixesForReport } from '../fixes/registry';
import { platformName } from '../fixes/vocabulary';
import type { Platform } from '../ids';
import { siteUrl as defaultSiteUrl } from '../site';
import type {
  AuditReport,
  CheckResult,
  EvidenceLevel,
  FactState,
  Fix,
  ReportFix,
  Status,
} from '../types';
import { reportSections } from './sections';

export interface MarkdownOptions {
  platform?: Platform; // default: the detected platform
  siteUrl?: string; // default: siteUrl()
}

const STATUS_WORDS: Readonly<Record<Status, string>> = {
  pass: 'PASS',
  warn: 'WARNING',
  fail: 'FAIL',
  info: 'INFO',
  na: 'NOT APPLICABLE',
  unknown: 'UNKNOWN',
};

const EVIDENCE_LABELS: Readonly<Record<EvidenceLevel, string>> = {
  required: 'REQUIRED',
  strong: 'STRONG',
  emerging: 'EMERGING',
  unproven: 'UNPROVEN',
};

const FACT_WORDS: Readonly<Record<FactState, string>> = {
  found: 'found',
  'jsonld-only': 'only in structured data',
  missing: 'missing',
  unknown: 'could not be read',
};

const EFFORT_WORDS: Readonly<Record<Fix['effort'], string>> = {
  minutes: 'minutes',
  hour: 'about an hour',
  'half-day': 'half a day',
};

const ROLE_WORDS: Readonly<Record<Fix['role'], string>> = {
  owner: 'site owner',
  developer: 'developer',
  content: 'content editor',
};

const ISO_MINUTE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;

interface Writer {
  platform: Platform;
  fixes: ReadonlyMap<string, ReportFix>;
}

/**
 * The report as a Markdown document (spec §5.2, the "copy Markdown" action). Text from the
 * scan goes through `mdText` (spec §9.1 rule 4), generated code through `fence`, and the
 * only link targets are Botside's sources, `siteUrl` and the hire link. Pure: dates come
 * from `report.fetchedAt`.
 */
export function toMarkdown(
  report: AuditReport,
  options: MarkdownOptions = {},
): string {
  const platform = options.platform ?? report.detection.platform;
  const site = options.siteUrl ?? defaultSiteUrl();
  const sections = reportSections(report);
  const writer: Writer = {
    platform,
    fixes: new Map(
      fixesForReport(report).map((entry) => [entry.fix.id, entry]),
    ),
  };

  const blocks: string[] = [...header(report, platform), ...score(report)];
  if (sections.fixList.length > 0) {
    blocks.push('## Fix list');
    sections.fixList.forEach((check, index) => {
      blocks.push(...checkBlock(check, writer, index + 1));
    });
  }
  if (sections.google.length > 0) {
    blocks.push(
      '## Google merchant-listing eligibility',
      "These checks follow Google's structured-data guidelines and are not counted in the score.",
    );
    for (const check of sections.google) {
      blocks.push(...checkBlock(check, writer));
    }
  }
  if (sections.handled.length > 0) {
    blocks.push('## Handled for you', list(sections.handled, withSummary));
  }
  if (sections.optional.length > 0) {
    blocks.push('## Optional and unproven');
    for (const check of sections.optional) {
      blocks.push(...checkBlock(check, writer));
    }
  }
  if (sections.passed.length > 0) {
    blocks.push(
      '## Passed',
      list(sections.passed, (check) => inert(check.title)),
    );
  }
  if (sections.notAssessed.length > 0) {
    blocks.push(
      '## Could not be assessed',
      list(sections.notAssessed, withSummary),
    );
  }
  blocks.push(...botView(report));
  blocks.push(
    '---',
    `Report by [Botside](${site}): fixes, not scores; evidence, not hype.`,
    `Need a hand with these fixes? <${AUTHOR.hireUrl}>`,
  );
  return `${blocks.join('\n\n')}\n`;
}

function header(report: AuditReport, platform: Platform): string[] {
  const { detection, score: result } = report;
  let platformLine = `${platformName(detection.platform)} (${detection.confidence} confidence)`;
  if (platform !== detection.platform) {
    platformLine += `; fixes shown for ${platformName(platform)}`;
  }
  const region = report.region === null ? '' : `, from ${inert(report.region)}`;
  return [
    `# AI-readiness report: ${inert(report.host)}`.trimEnd(),
    [
      `- **Page:** ${inert(report.url)}`,
      `- **Platform:** ${platformLine}`,
      `- **Scanned:** ${scannedAt(report.fetchedAt)}${region}. Prices and availability can differ by market.`,
      `- **Checks assessed:** ${result.assessed} of ${result.total}`,
    ].join('\n'),
  ];
}

function score(report: AuditReport): string[] {
  const result = report.score;
  if (!result.assessable || result.score === null) {
    const reason = result.reason === null ? '' : ` ${inert(result.reason)}`;
    return ['## Score', `**Not assessable.**${reason}`];
  }
  let line = `**${result.score} / 100** for reach and readability (reach ${groupScore(result.groups.reach)}, read ${groupScore(result.groups.read)}).`;
  if (result.capped) {
    line += ` A failed critical check caps the score at ${THRESHOLDS.criticalCap}.`;
  }
  return ['## Score', line];
}

function groupScore(value: number | null): string {
  return value === null ? 'not assessed' : String(value);
}

/** One check: heading, status and evidence, summary, details, fixes, sources. */
function checkBlock(
  check: CheckResult,
  writer: Writer,
  number?: number,
): string[] {
  const prefix = number === undefined ? '' : `${number}. `;
  const blocks = [
    `### ${prefix}${inert(check.title)}`.trimEnd(),
    `**${STATUS_WORDS[check.status]}** · ${labelled(EVIDENCE_LABELS[check.evidence.level], inert(check.evidence.scope))}`,
  ];
  const summary = inert(check.summary);
  if (summary !== '') blocks.push(summary);
  const details = (check.details ?? []).slice(0, EXPORT.maxDetailsPerCheck);
  if (details.length > 0) {
    blocks.push(
      details
        .map(
          (detail) => `- ${labelled(inert(detail.label), inert(detail.value))}`,
        )
        .join('\n'),
    );
  }
  for (const id of check.fixIds ?? []) {
    const entry = writer.fixes.get(id);
    if (entry === undefined) continue;
    if (entry.checkIds[0] === check.id) {
      blocks.push(...fixBlock(entry.fix, writer.platform));
    } else {
      blocks.push(`Fix: see "${inert(entry.fix.title)}" above.`);
    }
  }
  const sources = check.evidence.sourceIds
    .filter((id) => Object.hasOwn(SOURCES, id))
    .map((id) => `[${mdText(SOURCES[id].title)}](${SOURCES[id].url})`);
  if (sources.length > 0) blocks.push(`Sources: ${sources.join(', ')}`);
  return blocks;
}

// Every fix has a snippet for at least one platform (the plan's fix matrix), so a fix with
// none at all is what `generateFix` gives when its generator failed.
function fixBlock(fix: Fix, platform: Platform): string[] {
  const blocks = [
    `**Fix: ${inert(fix.title)}** (${EFFORT_WORDS[fix.effort]}, ${ROLE_WORDS[fix.role]})`,
    inert(fix.why),
  ];
  const snippet = fix.snippets[platform];
  if (snippet === undefined) {
    blocks.push(
      Object.keys(fix.snippets).length === 0
        ? 'This fix could not be generated here; see the report online.'
        : `There is no ${platformName(platform)} version of this fix.`,
    );
    return blocks;
  }
  if (snippet.kind === 'code') {
    if (snippet.filename !== undefined) blocks.push(inert(snippet.filename));
    blocks.push(fence(snippet.code, snippet.lang));
  } else {
    blocks.push(snippet.code.replace(/\n+$/, ''));
  }
  if (snippet.caveats.length > 0) {
    blocks.push(
      snippet.caveats.map((caveat) => `- ${inert(caveat)}`).join('\n'),
    );
  }
  return blocks;
}

function botView(report: AuditReport): string[] {
  const view = report.botView;
  const blocks = [
    '## What the bot received',
    `${view.wordCount} words in ${view.htmlBytes} bytes of HTML.`,
  ];
  if (view.facts.length > 0) {
    blocks.push(
      view.facts
        .map((fact) => `${inert(fact.label)}: ${FACT_WORDS[fact.state]}`)
        .join('; '),
    );
  }
  const chars = Array.from(view.excerpt);
  const cut = chars.length > EXPORT.botViewChars;
  const excerpt = inert(chars.slice(0, EXPORT.botViewChars).join(''));
  if (excerpt !== '') {
    blocks.push(`> ${excerpt}${cut || view.truncated ? '…' : ''}`);
  }
  return blocks;
}

function list(
  checks: readonly CheckResult[],
  line: (check: CheckResult) => string,
): string {
  return checks.map((check) => `- ${line(check)}`).join('\n');
}

function withSummary(check: CheckResult): string {
  return labelled(inert(check.title), inert(check.summary));
}

function labelled(label: string, value: string): string {
  return value === '' ? `${label}:` : `${label}: ${value}`;
}

function scannedAt(fetchedAt: string): string {
  const date = new Date(fetchedAt);
  const match = Number.isNaN(date.getTime())
    ? null
    : ISO_MINUTE.exec(date.toISOString());
  return match === null ? inert(fetchedAt) : `${match[1]} ${match[2]} UTC`;
}

/**
 * Scanned text as Markdown that shows the text itself: `mdText`, and then the `://` and
 * `www.` that a GFM renderer would turn into a link escaped, so no scanned text becomes one.
 */
function inert(text: string): string {
  return mdText(text)
    .replace(/:\/\//g, '\\://')
    .replace(/www\./gi, (www) => `${www.slice(0, 3)}\\.`);
}
