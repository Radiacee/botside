import { cacheLife } from 'next/cache';
import { z } from 'zod';
import { auditDigest } from '@/lib/agents/digest';
import {
  EXAMPLE_PAGE,
  auditCurl,
  explainCurl,
  mcpClientExample,
  mcpCurl,
  mcpEntry,
  mcpRemoteEntry,
  toolCall,
} from '@/lib/agents/examples';
import { TOOL_NAMES, TOOLS, type ToolName } from '@/lib/agents/spec';
import { safeJson } from '@/lib/fixes/escape';
import { highlight } from '@/lib/highlight';
import type { Highlighter } from '@/lib/report/snippet-view';
import type { HighlightedCode, SnippetLang } from '@/lib/report/view-types';
import { buildSample } from '@/lib/samples/build';
import { siteUrl } from '@/lib/site';
import type { AuditReport } from '@/lib/types';

/** The code blocks of the developers page. */
export type DeveloperBlock =
  | 'auditCurl'
  | 'mcpEntry'
  | 'mcpRemoteEntry'
  | 'mcpClient'
  | 'mcpCurl'
  | 'explainCurl'
  | 'sampleResult'
  | `input:${ToolName}`;

/** Everything the developers page shows that is computed: plain JSON, so it crosses the cache boundary. */
export interface DevelopersData {
  site: string;
  blocks: Record<DeveloperBlock, HighlightedCode>;
}

/**
 * The developers page's blocks, highlighted once and kept (U5: Shiki reads the clock, so it
 * runs in a cache scope). The sample result is the engine's audit of the Shopify sample over
 * the bundled fixture files, as the sample pages build it; a link-preview bot makes Next.js
 * render the page again, and this runs again then (fact V7).
 */
export async function developersData(): Promise<DevelopersData> {
  'use cache';
  cacheLife('max');
  const { report } = await buildSample('shopify-store');
  return buildDevelopersData(siteUrl(), report, highlight);
}

/**
 * The page's blocks for `site`: every request from lib/agents/examples.ts (rule A7), each
 * tool's input schema as the MCP endpoint lists it (without its `$schema` dialect, an outside
 * address), and `audit_site`'s answer for `sample`, as a first scan gives it.
 */
export async function buildDevelopersData(
  site: string,
  sample: AuditReport,
  highlightFn: Highlighter,
): Promise<DevelopersData> {
  const sources: [DeveloperBlock, string, SnippetLang][] = [
    ['auditCurl', auditCurl(site), 'txt'],
    ['mcpEntry', mcpEntry(site), 'json'],
    ['mcpRemoteEntry', mcpRemoteEntry(site), 'json'],
    ['mcpClient', mcpClientExample(site), 'tsx'],
    [
      'mcpCurl',
      mcpCurl(site, toolCall('audit_site', { url: EXAMPLE_PAGE })),
      'txt',
    ],
    ['explainCurl', explainCurl(site), 'txt'],
    [
      'sampleResult',
      safeJson(auditDigest(sample, { site, cache: 'miss' })),
      'json',
    ],
    ...TOOL_NAMES.map((name): [DeveloperBlock, string, SnippetLang] => [
      `input:${name}`,
      safeJson(inputSchema(name)),
      'json',
    ]),
  ];
  const blocks = await Promise.all(
    sources.map(
      async ([block, code, lang]): Promise<
        [DeveloperBlock, HighlightedCode]
      > => [block, { lang, code, html: await highlightFn(code, lang) }],
    ),
  );
  return {
    site,
    blocks: Object.fromEntries(blocks) as Record<
      DeveloperBlock,
      HighlightedCode
    >,
  };
}

// A tool's input as JSON Schema, converted as the MCP server converts it for tools/list.
function inputSchema(name: ToolName): Record<string, unknown> {
  const { $schema, ...schema } = z.toJSONSchema(TOOLS[name].input, {
    target: 'draft-2020-12',
    io: 'input',
  });
  void $schema;
  return schema;
}
