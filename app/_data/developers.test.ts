import { beforeAll, describe, expect, it } from 'vitest';
import { auditSiteOutput, TOOL_NAMES } from '@/lib/agents/spec';
import { FIX_IDS } from '@/lib/ids';
import { buildSample } from '@/lib/samples/build';
import type { AuditReport } from '@/lib/types';
import {
  buildDevelopersData,
  type DeveloperBlock,
  type DevelopersData,
} from './developers';

const SITE = 'https://botside.example';

async function fakeHighlight(code: string, lang: string): Promise<string> {
  return `<pre data-lang="${lang}"><code>${code.length}</code></pre>`;
}

const BLOCKS: readonly DeveloperBlock[] = [
  'auditCurl',
  'mcpEntry',
  'mcpRemoteEntry',
  'mcpClient',
  'mcpCurl',
  'explainCurl',
  'sampleResult',
  ...TOOL_NAMES.map((name) => `input:${name}` as const),
];

describe('buildDevelopersData', () => {
  let report: AuditReport;
  let data: DevelopersData;

  beforeAll(async () => {
    report = (await buildSample('shopify-store')).report;
    data = await buildDevelopersData(SITE, report, fakeHighlight);
  });

  it('has the ten blocks, highlighted', () => {
    expect(BLOCKS).toHaveLength(10);
    expect(Object.keys(data.blocks).toSorted()).toEqual([...BLOCKS].toSorted());
    expect(data.site).toBe(SITE);
    for (const block of BLOCKS) {
      const { code, lang, html } = data.blocks[block];
      expect(html, block).toBe(
        `<pre data-lang="${lang}"><code>${code.length}</code></pre>`,
      );
    }
  });

  it("shows audit_site's real answer for the Shopify sample", () => {
    const result = auditSiteOutput.parse(
      JSON.parse(data.blocks.sampleResult.code),
    );
    expect(result.cache).toBe('miss');
    expect(
      result.checks
        .filter((check) => check.section === 'fix-list')
        .map((check) => check.id),
    ).toEqual([
      'reach.robots-ai',
      'read.key-facts',
      'read.reviews-visible',
      'read.semantic-html',
    ]);
    expect(result.reportUrl.startsWith(SITE)).toBe(true);
  });

  it("prints each tool's input schema", () => {
    const schema = JSON.parse(data.blocks['input:get_fix_snippet'].code) as {
      properties: { fixId: { enum: string[] } };
    };
    expect(schema.properties.fixId.enum).toEqual([...FIX_IDS]);
    for (const name of TOOL_NAMES) {
      const input = JSON.parse(data.blocks[`input:${name}`].code) as Record<
        string,
        unknown
      >;
      expect(input.type, name).toBe('object');
      // The page names no outside address (U10): the schema's dialect is left out.
      expect(input, name).not.toHaveProperty('$schema');
    }
  });

  it('gives each block its language', () => {
    const langs = Object.fromEntries(
      BLOCKS.map((block) => [block, data.blocks[block].lang]),
    );
    expect(langs).toEqual({
      auditCurl: 'txt',
      mcpCurl: 'txt',
      explainCurl: 'txt',
      mcpClient: 'tsx',
      mcpEntry: 'json',
      mcpRemoteEntry: 'json',
      sampleResult: 'json',
      'input:list_checks': 'json',
      'input:get_fix_snippet': 'json',
      'input:audit_site': 'json',
    });
  });

  it('is plain JSON, so it crosses the cache boundary', () => {
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});
