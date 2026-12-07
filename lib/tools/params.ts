import { getCheck } from '../audit/registry';
import { LIMITS } from '../config';
import { normalizeInput } from '../fetch/url-policy';
import { safeOrigin } from '../fixes/escape';
import { genericFixContext } from '../fixes/generic-context';
import { generateFix } from '../fixes/registry';
import { TRAINING_TOKENS, platformName } from '../fixes/vocabulary';
import type { CheckId, Platform, SourceId } from '../ids';
import { EFFORT_LABELS, ROLE_LABELS } from '../report/labels';
import { asPlatform, firstValue, type RawParams } from '../report/params';
import { snippetView, type Highlighter } from '../report/snippet-view';
import type { SnippetView } from '../report/view-types';
import type { FixContext } from '../types';

/*
 * The two tools are the fix kit without a scan: each reads its query, builds a fix context
 * that holds no finding (fact V22) and shows one fix for one platform. Whatever the visitor
 * types reaches a snippet only through the URL policy here and the generators' own
 * `safeOrigin` and `safeUrl` (rule S2).
 */

/** The query of `/tools/ai-robots-txt`. `site` is as typed (trimmed, cut), '' when empty. */
export interface RobotsToolInput {
  platform: Platform;
  training: 'allow' | 'block';
  site: string;
}

/** The query of `/tools/product-json-ld`. */
export interface ProductToolInput {
  platform: Platform;
}

/**
 * The check each tool answers: its page shows that check's evidence stamp, and the tool's
 * `why` cites that check's sources (U10).
 */
export const TOOL_CHECKS = {
  'robots-ai-rules': 'reach.robots-ai',
  'product-jsonld': 'google.product-listing',
} as const satisfies Record<string, CheckId>;

export type ToolFixId = keyof typeof TOOL_CHECKS;

/** One fix for one platform, as a tool page shows it. */
export interface ToolResult {
  title: string;
  why: string;
  effort: string;
  role: string;
  platformName: string;
  snippet: SnippetView | null;
  /** The sources behind `why`: those of the check the tool answers. */
  sourceIds: readonly SourceId[];
}

/** Defaults: plain HTML, training crawlers left alone, no site. */
export function readRobotsTool(raw: RawParams): RobotsToolInput {
  return {
    platform: asPlatform(firstValue(raw, 'platform')) ?? 'html',
    training: firstValue(raw, 'training') === 'block' ? 'block' : 'allow',
    site: (firstValue(raw, 'site') ?? '').slice(0, LIMITS.maxUrlLength),
  };
}

/**
 * The generic context, with the training opt-out when asked for, and the typed site's origin
 * and sitemap when the URL policy accepts it and its host is plain enough for the generators
 * to write; otherwise the placeholder and no sitemap.
 */
export function robotsToolContext(input: RobotsToolInput): FixContext {
  const base = genericFixContext(input.platform);
  const site = acceptedSite(input.site);
  return {
    ...base,
    robots: {
      ...base.robots,
      blockedTraining: input.training === 'block' ? [...TRAINING_TOKENS] : [],
    },
    ...(site === null
      ? {}
      : {
          origin: site.origin,
          host: site.host,
          sitemapUrl: `${site.origin}/sitemap.xml`,
        }),
  };
}

/** True when a site was typed and the output cannot use it, so it names the placeholder. */
export function robotsToolSiteRefused(input: RobotsToolInput): boolean {
  return input.site !== '' && acceptedSite(input.site) === null;
}

/**
 * The typed site's URL when the URL policy accepts it and the generators can write its
 * origin (rule S2: `safeOrigin` keeps only a plain host); otherwise null.
 */
function acceptedSite(typed: string): URL | null {
  if (typed === '') return null;
  const verdict = normalizeInput(typed);
  const url = verdict.ok ? URL.parse(verdict.normalized) : null;
  return url !== null && safeOrigin({ origin: url.origin }) === url.origin
    ? url
    : null;
}

/** Default: Shopify. */
export function readProductTool(raw: RawParams): ProductToolInput {
  return { platform: asPlatform(firstValue(raw, 'platform')) ?? 'shopify' };
}

/**
 * The generic context and nothing else. No SEO plugin is ever set: with one, the generator
 * says that Botside saw it on this site, which a tool without a scan must not say (decision 16).
 */
export function productToolContext(input: ProductToolInput): FixContext {
  return genericFixContext(input.platform);
}

/** The fix for the context's platform, labelled and highlighted. Never rejects. */
export async function toolResult(
  fixId: ToolFixId,
  ctx: FixContext,
  highlightFn?: Highlighter,
): Promise<ToolResult> {
  const fix = generateFix(fixId, ctx);
  const snippet = fix.snippets[ctx.platform];
  return {
    title: fix.title,
    why: fix.why,
    effort: EFFORT_LABELS[fix.effort],
    role: ROLE_LABELS[fix.role],
    platformName: platformName(ctx.platform),
    snippet:
      snippet === undefined
        ? null
        : await snippetView(snippet, ctx.platform, highlightFn),
    sourceIds: getCheck(TOOL_CHECKS[fixId]).evidence.sourceIds,
  };
}
