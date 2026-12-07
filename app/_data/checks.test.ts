import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { CHECK_DOCS } from '@/lib/data/check-docs';
import { SOURCES } from '@/lib/data/sources';
import { FIX_META } from '@/lib/fixes/meta';
import { CHECK_IDS, PLATFORMS } from '@/lib/ids';
import { EFFORT_LABELS, GROUP_LABELS, ROLE_LABELS } from '@/lib/report/labels';
import { buildCheckPageData } from './checks';

async function fakeHighlight(code: string): Promise<string> {
  return `<pre class="shiki botside"><code>${code.length}</code></pre>`;
}

describe('buildCheckPageData', () => {
  it('describes every check from its definition and its texts', async () => {
    for (const id of CHECK_IDS) {
      const check = getCheck(id);
      const data = await buildCheckPageData(id, fakeHighlight);
      expect(data.id).toBe(id);
      expect(data.title).toBe(check.title);
      expect(data.group).toBe(GROUP_LABELS[check.group]);
      expect(data.evidence.level).toBe(check.evidence.level);
      expect(data.evidence.scope).toBe(check.evidence.scope);
      expect(data.doc).toEqual(CHECK_DOCS[id]);
      expect(data.sources.map((source) => source.id)).toEqual(
        check.evidence.sourceIds,
      );
      expect(data.fixes.map((fix) => fix.id)).toEqual(check.fixIds);
    }
  });

  it('marks a source known from a search summary', async () => {
    const data = await buildCheckPageData('reach.robots-ai', fakeHighlight);
    for (const source of data.sources) {
      expect(source.url).toBe(SOURCES[source.id].url);
      expect(source.searchLevel).toBe(
        SOURCES[source.id].confidence === 'search',
      );
    }
  });

  it('gives each fix its labels and a version for every platform it has', async () => {
    const data = await buildCheckPageData('reach.robots-ai', fakeHighlight);
    const [fix] = data.fixes;
    expect(fix.title).toBe(FIX_META['robots-ai-rules'].title);
    expect(fix.effort).toBe(EFFORT_LABELS[FIX_META['robots-ai-rules'].effort]);
    expect(fix.role).toBe(ROLE_LABELS[FIX_META['robots-ai-rules'].role]);
    expect(fix.versions.map((version) => version.platform)).toEqual([
      ...PLATFORMS,
    ]);
    expect(fix.versions.map((version) => version.name)).toEqual([
      'Shopify',
      'WordPress',
      'Webflow',
      'Next.js',
      'HTML',
    ]);
    for (const version of fix.versions) {
      expect(version.snippet.platform).toBe(version.platform);
    }
  });

  it('has no fix for a check that offers none', async () => {
    const data = await buildCheckPageData(
      'reach.redirects-canonical',
      fakeHighlight,
    );
    expect(data.fixes).toEqual([]);
  });

  it('marks as optional the checks whose fixes a report lists as optional extras', async () => {
    // lib/report/sections.ts: outside the Google group, an `info` result goes to the optional
    // list, and only the unweighted checks return `info`.
    const optional: string[] = [];
    for (const id of CHECK_IDS) {
      const data = await buildCheckPageData(id, fakeHighlight);
      if (data.optional) optional.push(id);
    }
    expect(optional.toSorted()).toEqual(
      [
        'reach.content-signals',
        'agents.discovery-files',
        'agents.markdown-negotiation',
        'agents.ucp-profile',
      ].toSorted(),
    );
  });

  it('says nothing about a scanned site', async () => {
    for (const id of CHECK_IDS) {
      const text = JSON.stringify(await buildCheckPageData(id, fakeHighlight));
      expect(text, id).not.toMatch(
        /Botside saw|Botside found|did not detect|Your current/,
      );
    }
  });
});
