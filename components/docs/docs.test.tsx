import { describe, expect, it } from 'vitest';
import { buildCheckPageData, type CheckPageData } from '@/app/_data/checks';
import { FIX_META } from '@/lib/fixes/meta';
import { CHECK_IDS, GROUPS } from '@/lib/ids';
import { checkPath } from '@/lib/pages';
import {
  EFFORT_LABELS,
  EVIDENCE_LABELS,
  EVIDENCE_MEANINGS,
  GROUP_LABELS,
  ROLE_LABELS,
} from '@/lib/report/labels';
import type { HighlightedCode, SnippetView } from '@/lib/report/view-types';
import type { EvidenceLevel } from '@/lib/types';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import { CheckDocView } from './check-doc';
import { CheckTable } from './check-table';
import { EvidenceTable } from './evidence-table';

const FIXES_OPENING =
  'A report offers these fixes when this check finds a problem. The versions below are the general ones: a report fills in what it found on the site.';
const OPTIONAL_OPENING =
  'A report lists these as optional extras when this check finds nothing in place. The versions below are the general ones: a report fills in what it found on the site.';
const NO_FIX =
  'Botside offers no fix for this check: it reports what it finds.';
const SECTION_TITLES = [
  'What it tests',
  'How Botside decides',
  'What this cannot tell you',
  'Sources',
  'Fixes',
];
const LEVELS: EvidenceLevel[] = ['required', 'strong', 'emerging', 'unproven'];

function escaped(code: string): string {
  return code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

async function fakeHighlight(code: string): Promise<string> {
  return `<pre class="shiki botside" tabindex="0"><code>${escaped(code)}</code></pre>`;
}

function highlighted(code: string, lang: HighlightedCode['lang']) {
  return { lang, code, html: `<pre><code>${escaped(code)}</code></pre>` };
}

function codeSnippet(platform: SnippetView['platform']): SnippetView {
  return {
    kind: 'code',
    platform,
    filename: 'robots.txt',
    code: highlighted('User-agent: OAI-SearchBot\nAllow: /\n', 'txt'),
    caveats: [],
  };
}

// A check page by hand: one fix with five versions and one with a single version.
function makeData(overrides: Partial<CheckPageData> = {}): CheckPageData {
  return {
    id: 'reach.robots-ai',
    title: 'robots.txt lets AI search bots in',
    group: 'Reach',
    evidence: {
      level: 'required',
      label: 'REQUIRED',
      scope:
        'Robots Exclusion Protocol (RFC 9309), for crawlers that honour it',
    },
    weightNote: 'Counts toward the score (critical weight).',
    optional: false,
    doc: {
      tests: 'Botside reads robots.txt and evaluates the page.',
      decides: 'Fail: a core crawler is blocked. Pass otherwise.',
      limits: 'robots.txt binds only crawlers that follow it.',
    },
    sources: [
      {
        id: 'rfc9309',
        title: 'RFC 9309: Robots Exclusion Protocol',
        publisher: 'IETF',
        url: 'https://www.rfc-editor.org/rfc/rfc9309',
        searchLevel: false,
      },
    ],
    fixes: [
      {
        id: 'robots-ai-rules',
        title: 'Let AI search crawlers through robots.txt',
        effort: EFFORT_LABELS.minutes,
        role: ROLE_LABELS.developer,
        versions: (
          ['shopify', 'wordpress', 'webflow', 'nextjs', 'html'] as const
        ).map((platform) => ({
          platform,
          name: platform.toUpperCase(),
          snippet: codeSnippet(platform),
        })),
      },
      {
        id: 'sitemap',
        title: 'Publish a sitemap',
        effort: EFFORT_LABELS.minutes,
        role: ROLE_LABELS.developer,
        versions: [
          {
            platform: 'html',
            name: 'HTML',
            snippet: {
              kind: 'instructions',
              platform: 'html',
              steps: [[{ kind: 'text', text: 'Upload the file.' }]],
              blocks: [highlighted('<urlset></urlset>\n', 'html')],
              caveats: [],
            },
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('CheckDocView', () => {
  it('has one h1 and the five sections in order', () => {
    const $ = renderHtml(<CheckDocView data={makeData()} />);
    expect($('h1').length).toBe(1);
    expect($('h1').text()).toBe('robots.txt lets AI search bots in');
    expect(
      $('h2')
        .map((_, el) => $(el).text())
        .get(),
    ).toEqual(SECTION_TITLES);
  });

  it('shows the group, the stamp with its scope and the weight note as lede', () => {
    const $ = renderHtml(<CheckDocView data={makeData()} />);
    const lede = $('[data-part="lede"]');
    expect(lede.text()).toContain('Reach');
    expect(lede.find('[data-ui="stamp"][data-level="required"]').length).toBe(
      1,
    );
    expect(lede.find('[data-part="scope"]').text()).toBe(
      'Robots Exclusion Protocol (RFC 9309), for crawlers that honour it',
    );
    expect(lede.text()).toContain('Counts toward the score (critical weight).');
  });

  it('prints the three texts of the check', () => {
    const data = makeData();
    const text = renderHtml(<CheckDocView data={data} />).text();
    expect(text).toContain(data.doc.tests);
    expect(text).toContain(data.doc.decides);
    expect(text).toContain(data.doc.limits);
  });

  it('lists the sources as links', () => {
    const $ = renderHtml(<CheckDocView data={makeData()} />);
    expect($('[data-ui="sources"] a').attr('href')).toBe(
      'https://www.rfc-editor.org/rfc/rfc9309',
    );
    // The section's h2 names it; the list adds no second "Sources" label.
    expect(
      $('#sources')
        .text()
        .match(/Sources/g),
    ).toHaveLength(1);
  });

  it('shows one closed disclosure per version, under the fix title, effort and role', () => {
    const $ = renderHtml(<CheckDocView data={makeData()} />);
    const details = $('details');
    expect(details.length).toBe(6);
    expect(details.filter('[open]').length).toBe(0);
    expect(
      $('h3')
        .map((_, el) => $(el).text())
        .get(),
    ).toEqual([
      'Let AI search crawlers through robots.txt',
      'Publish a sitemap',
    ]);
    expect($.text()).toContain(
      `${EFFORT_LABELS.minutes} · ${ROLE_LABELS.developer}`,
    );
    expect(details.first().find('summary').text()).toBe('SHOPIFY');
    expect(details.first().find('[data-ui="code-block"]').length).toBe(1);
    expect(details.last().find('[data-ui="snippet"]').attr('data-kind')).toBe(
      'instructions',
    );
  });

  it('opens the fixes with one sentence, once', () => {
    const text = renderHtml(<CheckDocView data={makeData()} />).text();
    expect(text.split(FIXES_OPENING).length - 1).toBe(1);
    expect(text).not.toContain(NO_FIX);
    expect(text).not.toContain(OPTIONAL_OPENING);
  });

  it('opens the fixes of an informational check as optional extras', () => {
    const text = renderHtml(
      <CheckDocView data={makeData({ optional: true })} />,
    ).text();
    expect(text.split(OPTIONAL_OPENING).length - 1).toBe(1);
    expect(text).not.toContain(FIXES_OPENING);
  });

  it('opens the fixes of the real informational checks as optional extras', async () => {
    for (const id of [
      'reach.content-signals',
      'agents.discovery-files',
    ] as const) {
      const data = await buildCheckPageData(id, fakeHighlight);
      const text = renderHtml(<CheckDocView data={data} />).text();
      expect(text, id).toContain(OPTIONAL_OPENING);
      expect(text, id).not.toContain(FIXES_OPENING);
    }
  });

  it('says so when the check has no fix', () => {
    const text = renderHtml(
      <CheckDocView data={makeData({ fixes: [] })} />,
    ).text();
    expect(text).toContain(NO_FIX);
    expect(text).not.toContain(FIXES_OPENING);
  });

  it('says so when the check cites no source', () => {
    const $ = renderHtml(<CheckDocView data={makeData({ sources: [] })} />);
    expect($('h2').eq(3).text()).toBe('Sources');
    expect($('[data-ui="sources"]').length).toBe(0);
    expect($.text()).toContain('This check cites no outside source');
  });

  it('ends with a link to every check and an address form', () => {
    const $ = renderHtml(<CheckDocView data={makeData()} />);
    expect($('a[href="/methodology#checks"]').text()).toBe('All checks');
    const form = $('[data-ui="url-form"]');
    expect(form.length).toBe(1);
    expect(form.find('label').text()).toBe('Check your own page');
  });

  it('never prints the why of a fix, which can state a finding', async () => {
    for (const id of ['read.raw-text', 'reach.fetch'] as const) {
      const data = await buildCheckPageData(id, fakeHighlight);
      const $ = renderHtml(<CheckDocView data={data} />);
      expect(data.fixes.length).toBeGreaterThan(0);
      const text = $.text();
      for (const fix of data.fixes) {
        expect(text, fix.id).toContain(fix.title);
        expect(text, fix.id).not.toContain(FIX_META[fix.id].why);
      }
      expect(inertProblems($)).toEqual([]);
    }
  });
});

describe('EvidenceTable', () => {
  it('has a row for each level: its stamp, meaning and score effect', () => {
    const $ = renderHtml(<EvidenceTable />);
    const rows = $('tbody tr');
    expect(rows.length).toBe(4);
    rows.each((index, row) => {
      const level = LEVELS[index];
      const cells = $(row).children();
      expect(
        $(row).find(`[data-ui="stamp"][data-level="${level}"]`).text(),
      ).toBe(EVIDENCE_LABELS[level]);
      expect(cells.eq(1).text()).toBe(EVIDENCE_MEANINGS[level].meaning);
      expect(cells.eq(2).text()).toBe(EVIDENCE_MEANINGS[level].scoreEffect);
    });
  });
});

describe('CheckTable', () => {
  it('links the 18 checks in order, under the four group headings', () => {
    const $ = renderHtml(<CheckTable />);
    expect(
      $('a')
        .map((_, el) => $(el).attr('href'))
        .get(),
    ).toEqual(CHECK_IDS.map(checkPath));
    expect(
      $('h3')
        .map((_, el) => $(el).text())
        .get(),
    ).toEqual(GROUPS.map((group) => GROUP_LABELS[group]));
    expect($('[data-ui="stamp"]').length).toBe(CHECK_IDS.length);
  });

  it('puts each check under its own group', () => {
    const $ = renderHtml(<CheckTable />);
    for (const group of GROUPS) {
      const hrefs = $(`[data-group="${group}"] a`)
        .map((_, el) => $(el).attr('href'))
        .get();
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of hrefs) expect(href).toContain(`/checks/${group}.`);
    }
  });
});
