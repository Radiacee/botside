import { FIX_IDS, type FixId } from '../ids';
import { logFailure } from '../log';
import { reportSections } from '../report/sections';
import type {
  AuditReport,
  Fix,
  FixContext,
  FixGenerator,
  ReportFix,
} from '../types';
import { fix as agentsFiles } from './agents-files';
import { fix as appShellSsr } from './app-shell-ssr';
import { fix as botChallenge } from './bot-challenge';
import { fix as contentSignals } from './content-signals';
import { fixMeta } from './meta';
import { fix as metaOpenGraph } from './meta-open-graph';
import { fix as nextMetadataInHead } from './next-metadata-in-head';
import { fix as noindexRemoval } from './noindex-removal';
import { fix as organizationJsonld } from './organization-jsonld';
import { fix as productJsonld } from './product-jsonld';
import { fix as reviewsServerRendered } from './reviews-server-rendered';
import { fix as robotsAiRules } from './robots-ai-rules';
import { fix as robotsUnblockPolicies } from './robots-unblock-policies';
import { fix as semanticHtml } from './semantic-html';
import { fix as sitemap } from './sitemap';

// Typed as a full record, so a fix missing from the registry fails to compile.
const BY_ID: Record<FixId, FixGenerator> = {
  'robots-ai-rules': robotsAiRules,
  'robots-unblock-policies': robotsUnblockPolicies,
  'product-jsonld': productJsonld,
  'organization-jsonld': organizationJsonld,
  'meta-open-graph': metaOpenGraph,
  'reviews-server-rendered': reviewsServerRendered,
  'next-metadata-in-head': nextMetadataInHead,
  'agents-files': agentsFiles,
  'noindex-removal': noindexRemoval,
  sitemap,
  'app-shell-ssr': appShellSsr,
  'bot-challenge': botChallenge,
  'content-signals': contentSignals,
  'semantic-html': semanticHtml,
};

/** Every fix generator, in `FIX_IDS` order. */
export const FIXES: readonly FixGenerator[] = FIX_IDS.map((id) => BY_ID[id]);

export function getFix(id: FixId): FixGenerator {
  return BY_ID[id];
}

/**
 * The fix for a site. Generators never throw by contract; one that does all the same gives
 * the fix's metadata with no snippets, and the failure is logged as one JSON line
 * (`fix-failed`, with the fix's id).
 */
export function generateFix(id: FixId, ctx: FixContext): Fix {
  try {
    return getFix(id).generate(ctx);
  } catch (error) {
    logFailure('fix-failed', error, { fix: id });
    return { ...fixMeta(id), snippets: {} };
  }
}

/**
 * The fixes a report offers, each once, in the order the report shows them: the checks of
 * the fix list, then the Google group, then the optional items (`reportSections`), and
 * within a check its `fixIds` in order. A fix is generated from the report's fix context
 * where it first appears and lists every check that offers it. A fix id that is not in
 * `FIX_IDS` (a report from elsewhere) is skipped.
 */
export function fixesForReport(report: AuditReport): ReportFix[] {
  const { fixList, google, optional } = reportSections(report);
  const fixes = new Map<FixId, ReportFix>();
  for (const check of [...fixList, ...google, ...optional]) {
    for (const id of check.fixIds ?? []) {
      if (!isFixId(id)) continue;
      const listed = fixes.get(id);
      if (listed === undefined) {
        const fix = generateFix(id, report.fixContext);
        fixes.set(id, { fix, checkIds: [check.id] });
      } else {
        listed.checkIds.push(check.id);
      }
    }
  }
  return [...fixes.values()];
}

function isFixId(id: string): id is FixId {
  return (FIX_IDS as readonly string[]).includes(id);
}
