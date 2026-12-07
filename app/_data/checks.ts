import { cacheLife } from 'next/cache';
import { getCheck } from '@/lib/audit/registry';
import { CHECK_DOCS, type CheckDoc } from '@/lib/data/check-docs';
import { SOURCES } from '@/lib/data/sources';
import { genericFixContext } from '@/lib/fixes/generic-context';
import { generateFix } from '@/lib/fixes/registry';
import { platformName } from '@/lib/fixes/vocabulary';
import { highlight } from '@/lib/highlight';
import {
  CHECK_IDS,
  PLATFORMS,
  type CheckId,
  type FixId,
  type Platform,
  type SourceId,
} from '@/lib/ids';
import {
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  GROUP_LABELS,
  ROLE_LABELS,
  weightNote,
} from '@/lib/report/labels';
import { snippetView, type Highlighter } from '@/lib/report/snippet-view';
import type { SnippetView, SourceView } from '@/lib/report/view-types';
import type { EvidenceLevel } from '@/lib/types';

/** Everything the page of one check shows: plain JSON, so it crosses the cache boundary. */
export interface CheckPageData {
  id: CheckId;
  title: string;
  group: string;
  evidence: { level: EvidenceLevel; label: string; scope: string };
  weightNote: string;
  /**
   * Whether a report lists this check's fixes as optional extras rather than as fixes for a
   * problem: an unweighted check outside the Google group only ever returns `info` (or `na`,
   * `unknown`), which `reportSections` puts in the optional list.
   */
  optional: boolean;
  doc: CheckDoc;
  sources: SourceView[];
  fixes: {
    id: FixId;
    title: string;
    effort: string;
    role: string;
    versions: { platform: Platform; name: string; snippet: SnippetView }[];
  }[];
}

/** Whether a route segment names a check: '/checks/not-a-check' is a 404. */
export function isCheckId(value: string): value is CheckId {
  return (CHECK_IDS as readonly string[]).includes(value);
}

/**
 * The page of one check, highlighted once and kept (U5: Shiki reads the clock, so it runs in
 * a cache scope). A link-preview bot makes Next.js render the page again, and this runs again
 * then (fact V7).
 */
export async function checkPageData(id: CheckId): Promise<CheckPageData> {
  'use cache';
  cacheLife('max');
  return buildCheckPageData(id, highlight);
}

/**
 * The page of one check, from its definition, its texts and the general version of each fix
 * it offers. The fixes are generated from `genericFixContext` with no override, so no snippet
 * states a finding (fact V22); a fix's `why` is left out for the same reason.
 */
export async function buildCheckPageData(
  id: CheckId,
  highlightFn: Highlighter,
): Promise<CheckPageData> {
  const check = getCheck(id);
  const fixes = await Promise.all(
    check.fixIds.map(async (fixId) => {
      const generated = PLATFORMS.map((platform) => ({
        platform,
        fix: generateFix(fixId, genericFixContext(platform)),
      }));
      const [{ fix: first }] = generated;
      const versions = await Promise.all(
        generated.flatMap(({ platform, fix }) => {
          const snippet = fix.snippets[platform];
          if (snippet === undefined) return [];
          return [
            snippetView(snippet, platform, highlightFn).then((view) => ({
              platform,
              name: platformName(platform),
              snippet: view,
            })),
          ];
        }),
      );
      return {
        id: fixId,
        title: first.title,
        effort: EFFORT_LABELS[first.effort],
        role: ROLE_LABELS[first.role],
        versions,
      };
    }),
  );
  return {
    id,
    title: check.title,
    group: GROUP_LABELS[check.group],
    evidence: {
      level: check.evidence.level,
      label: EVIDENCE_LABELS[check.evidence.level],
      scope: check.evidence.scope,
    },
    weightNote: weightNote(check.group, check.weight),
    optional: check.weight === 'none' && check.group !== 'google',
    doc: CHECK_DOCS[id],
    sources: sourceViews(check.evidence.sourceIds),
    fixes,
  };
}

/** Sources as a SourceList shows them; one known only from a search summary is marked. */
export function sourceViews(ids: readonly SourceId[]): SourceView[] {
  return ids.flatMap((id) => {
    if (!Object.hasOwn(SOURCES, id)) return [];
    const { title, publisher, url, confidence } = SOURCES[id];
    return [
      { id, title, publisher, url, searchLevel: confidence === 'search' },
    ];
  });
}
