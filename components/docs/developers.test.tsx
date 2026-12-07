import { describe, expect, it } from 'vitest';
import type { DeveloperBlock, DevelopersData } from '@/app/_data/developers';
import { TOOL_NAMES, TOOLS } from '@/lib/agents/spec';
import { POLICY } from '@/lib/data/policy-facts';
import { TOOL_RETURNS } from '@/lib/data/developer-docs';
import type { HighlightedCode } from '@/lib/report/view-types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import { DevelopersDoc } from './developers-doc';
import { DocTable } from './doc-table';
import { ToolDoc } from './tool-doc';

const SITE = 'https://botside.example';

const SECTIONS = [
  'The JSON API',
  'The MCP endpoint',
  'The three tools',
  'Text from the audited site',
  'Limits',
  'The optional summary',
  'What the API does not do',
];

function escaped(code: string): string {
  return code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function highlighted(
  code: string,
  lang: HighlightedCode['lang'],
): HighlightedCode {
  return { lang, code, html: `<pre><code>${escaped(code)}</code></pre>` };
}

// A page's data by hand: each block holds its own name as code.
function makeData(): DevelopersData {
  const names: DeveloperBlock[] = [
    'auditCurl',
    'mcpEntry',
    'mcpRemoteEntry',
    'mcpClient',
    'mcpCurl',
    'explainCurl',
    'sampleResult',
    ...TOOL_NAMES.map((name) => `input:${name}` as const),
  ];
  return {
    site: SITE,
    blocks: Object.fromEntries(
      names.map((name) => [name, highlighted(`block ${name}`, 'json')]),
    ) as Record<DeveloperBlock, HighlightedCode>,
  };
}

describe('DocTable', () => {
  it('is a captioned table in a focusable region, with a header cell per column', () => {
    const $ = renderHtml(
      <DocTable
        caption="Errors"
        head={['Status', 'Code', 'When']}
        rows={[
          ['400', 'invalid-request', 'A sentence.'],
          ['403', 'cross-site', 'Another sentence.'],
        ]}
      />,
    );
    const region = $('[role="region"]');
    expect(region.attr('aria-label')).toBe('Errors');
    expect(region.attr('tabindex')).toBe('0');
    expect(region.find('table')).toHaveLength(1);
    expect(region.find('caption').text()).toBe('Errors');
    expect(region.find('th[scope="col"]')).toHaveLength(3);
    expect(region.find('tbody tr')).toHaveLength(2);
  });

  it('shows text as text', () => {
    const $ = renderHtml(
      <DocTable caption={HOSTILE} head={[HOSTILE]} rows={[[HOSTILE]]} />,
    );
    expect(inertProblems($)).toEqual([]);
    expect($('td').text()).toBe(HOSTILE);
  });
});

describe('ToolDoc', () => {
  it('shows the name, the description, the input and what the tool returns', () => {
    const tool = TOOLS.audit_site;
    const $ = renderHtml(
      <ToolDoc
        tool={tool}
        input={highlighted('{"type":"object"}', 'json')}
        returns={TOOL_RETURNS.audit_site}
      />,
    );
    expect($('h3 code').text()).toBe('audit_site');
    expect($.text()).toContain(tool.description);
    expect($('[data-ui="code-block"]')).toHaveLength(1);
    expect($.text()).toContain(TOOL_RETURNS.audit_site);
  });

  it('shows text as text', () => {
    const $ = renderHtml(
      <ToolDoc
        tool={{ ...TOOLS.list_checks, description: HOSTILE }}
        input={highlighted(HOSTILE, 'json')}
        returns={HOSTILE}
      />,
    );
    expect(inertProblems($)).toEqual([]);
  });
});

describe('DevelopersDoc', () => {
  const $ = renderHtml(<DevelopersDoc data={makeData()} />);
  const text = $.text();

  it('has one h1 and the seven sections in order', () => {
    expect($('h1')).toHaveLength(1);
    expect(
      $('h2')
        .map((_, element) => $(element).text())
        .get(),
    ).toEqual(SECTIONS);
  });

  it('documents the three tools, with the sample result closed', () => {
    expect(
      $('h3 code')
        .map((_, element) => $(element).text())
        .get(),
    ).toEqual([...TOOL_NAMES]);
    expect($('details')).toHaveLength(1);
    expect($('details').attr('open')).toBeUndefined();
    expect($('details [data-ui="code-block"]').text()).toContain(
      'block sampleResult',
    );
  });

  it('prints every block once', () => {
    for (const name of Object.keys(makeData().blocks)) {
      expect(text.split(`block ${name}`).length - 1, name).toBe(1);
    }
  });

  it('has the two tables and only internal links', () => {
    expect($('table')).toHaveLength(2);
    const hrefs = $('a')
      .map((_, element) => $(element).attr('href'))
      .get();
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href.startsWith('/'), href).toBe(true);
  });

  it('names the endpoints at the site', () => {
    expect(text).toContain(`${SITE}/api/audit`);
    expect(text).toContain(`${SITE}/api/mcp`);
    expect(text).toContain(`${SITE}/api/explain`);
  });

  it('states the limits the code keeps', () => {
    expect(text).toContain(
      `${POLICY.scansPerClient} per caller address and ${POLICY.scansPerSite} per site in each ${POLICY.windowMinutes}-minute window`,
    );
    expect(text).toContain(
      `kept for ${POLICY.cacheHours} hours (${POLICY.shortCacheMinutes} minutes when the page could not be scored)`,
    );
    expect(text).toContain(
      `${POLICY.concurrentScans} at once on one server, at most ${POLICY.concurrentScansPerClient} of them for one address`,
    );
    expect(text).toContain(`up to ${POLICY.mcpBodyKilobytes} KB`);
    expect(text).toContain(
      `limited to ${POLICY.summariesPerClient} per caller address`,
    );
    expect(text).toContain(
      `at most ${POLICY.maxRequests} fetches as BotsideBot, each following at most ${POLICY.maxRedirects} redirects`,
    );
  });

  it('lists the report fields that hold text from the site', () => {
    const untrusted = $('#untrusted ul code')
      .map((_, element) => $(element).text())
      .get();
    expect(untrusted).toEqual([
      'detection.theme',
      'samplePage',
      'checks[].summary',
      'checks[].details',
      'botView.excerpt',
      'fetches[].url',
      'fixContext',
    ]);
  });

  it('is inert', () => {
    expect(inertProblems($)).toEqual([]);
  });
});
