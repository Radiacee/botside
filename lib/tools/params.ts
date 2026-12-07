import { LIMITS } from '../config';
import { normalizeInput } from '../fetch/url-policy';
import { genericFixContext } from '../fixes/generic-context';
import { generateFix } from '../fixes/registry';
import { TRAINING_TOKENS, platformName } from '../fixes/vocabulary';
import type { FixId, Platform } from '../ids';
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

/** One fix for one platform, as a tool page shows it. */
export interface ToolResult {
  title: string;
  why: string;
  effort: string;
  role: string;
  platformName: string;
  snippet: SnippetView | null;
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
 * and sitemap when the URL policy accepts it; otherwise the placeholder and no sitemap.
 */
export function robotsToolContext(input: RobotsToolInput): FixContext {
  const base = genericFixContext(input.platform);
  const verdict = input.site === '' ? null : normalizeInput(input.site);
  const site = verdict?.ok ? URL.parse(verdict.normalized) : null;
  return genericFixContext(input.platform, {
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
  });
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
  fixId: FixId,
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
  };
}
