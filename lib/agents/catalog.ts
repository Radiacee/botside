import { CHECKS } from '../audit/registry';
import { CHECK_DOCS } from '../data/check-docs';
import { genericFixContext } from '../fixes/generic-context';
import { FIX_META } from '../fixes/meta';
import { generateFix } from '../fixes/registry';
import { platformName } from '../fixes/vocabulary';
import { FIX_IDS, PLATFORMS, type FixId, type Platform } from '../ids';
import { checkPath } from '../pages';
import { EVIDENCE_LABELS, weightNote } from '../report/labels';
import type { Snippet } from '../types';
import {
  GENERAL_FIX_NOTE,
  type FixSnippetOutput,
  type ListChecksOutput,
} from './spec';

/*
 * The two tools that need no scan: list_checks and get_fix_snippet. Pure: every string is
 * Botside's own, from the registries and the general fix context, and nothing here can reach a
 * runtime or a report (rule A2).
 */

/** The general version of a fix for a platform: undefined where the fix has none. */
function generalSnippet(fixId: FixId, platform: Platform): Snippet | undefined {
  return generateFix(fixId, genericFixContext(platform)).snippets[platform];
}

// The platforms of each fix, worked out once per process: the general versions never change.
const PLATFORMS_OF = new Map<FixId, readonly Platform[]>();

/** The platforms a fix has a general version for, in `PLATFORMS` order; a fresh array each call. */
function platformsOf(fixId: FixId): Platform[] {
  let platforms = PLATFORMS_OF.get(fixId);
  if (platforms === undefined) {
    platforms = PLATFORMS.filter(
      (platform) => generalSnippet(fixId, platform) !== undefined,
    );
    PLATFORMS_OF.set(fixId, platforms);
  }
  return [...platforms];
}

/** The result of list_checks: every check, every fix and every platform, with `site` in the links. */
export function listChecks(site: string): ListChecksOutput {
  return {
    checks: CHECKS.map((check) => ({
      id: check.id,
      title: check.title,
      group: check.group,
      evidence: {
        level: check.evidence.level,
        label: EVIDENCE_LABELS[check.evidence.level],
        scope: check.evidence.scope,
      },
      weight: check.weight,
      scoring: weightNote(check.group, check.weight),
      tests: CHECK_DOCS[check.id].tests,
      decides: CHECK_DOCS[check.id].decides,
      limits: CHECK_DOCS[check.id].limits,
      fixIds: [...check.fixIds],
      docsUrl: site + checkPath(check.id),
    })),
    fixes: FIX_IDS.map((id) => ({
      id,
      title: FIX_META[id].title,
      effort: FIX_META[id].effort,
      role: FIX_META[id].role,
      platforms: platformsOf(id),
    })),
    platforms: PLATFORMS.map((id) => ({ id, name: platformName(id) })),
  };
}

/**
 * The result of get_fix_snippet: the general version of one fix for one platform, without the
 * fix's `why` (three of them state a finding, which is false without a scan). Where the fix has
 * no version for the platform, `snippet` is null and `availablePlatforms` names those it has.
 */
export function fixSnippet(fixId: FixId, platform: Platform): FixSnippetOutput {
  const snippet = generalSnippet(fixId, platform);
  return {
    fixId,
    platform,
    platformName: platformName(platform),
    title: FIX_META[fixId].title,
    effort: FIX_META[fixId].effort,
    role: FIX_META[fixId].role,
    checkIds: CHECKS.filter((check) => check.fixIds.includes(fixId)).map(
      (check) => check.id,
    ),
    snippet:
      snippet === undefined
        ? null
        : {
            kind: snippet.kind,
            lang: snippet.lang,
            filename: snippet.filename ?? null,
            code: snippet.code,
            caveats: [...snippet.caveats],
          },
    availablePlatforms: platformsOf(fixId),
    note: GENERAL_FIX_NOTE,
  };
}
