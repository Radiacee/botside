import type { CheerioAPI } from 'cheerio';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { FIX_META } from '@/lib/fixes/meta';
import {
  CATALOG_NOTICES,
  SUMMARY_NOTICES,
  SUMMARY_SOURCE_NOTES,
} from '@/lib/report/labels';
import type {
  CatalogView,
  FetchRowView,
  SummaryView,
} from '@/lib/report/view-types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import {
  makeCatalogView,
  makeCheckView,
  makeFixView,
  makeReportView,
  hostileReportView,
} from '@/test/helpers/report-view';
import { CatalogSection } from './catalog-section';
import { CheckCard } from './check-card';
import { CheckRoll, ROLL_TITLES } from './check-roll';
import { EmptyState } from './empty-state';
import { FetchLog } from './fetch-log';
import { FetchRow } from './fetch-row';
import { FixCard } from './fix-card';
import { FixList } from './fix-list';
import { FooterCta } from './footer-cta';
import { FreshScan } from './fresh-scan';
import { GooglePanel } from './google-panel';
import { HandledList } from './handled-list';
import { OptionalList } from './optional-list';
import { RefusalPanel } from './refusal-panel';
import { Report } from './report';
import { ReportActions } from './report-actions';
import { ReportHeader } from './report-header';
import { ScorePanel } from './score-panel';
import { SummarySection } from './summary-section';
import { BotViewPanel } from './bot-view';

const H2_ORDER = [
  'Score',
  'What the bot received',
  'Fix list',
  'Google merchant-listing eligibility',
  'Handled for you',
  'Optional and unproven',
  'Passed',
  'Could not be assessed',
  'Not applicable',
  'Product data sample',
  'What Botside fetched',
  'Want these fixes done for you?',
];
const MARKERS = ['<script', '{{ 7*7 }}', '<?php'];

const BLOCKS = new Set([
  'p',
  'li',
  'dt',
  'dd',
  'div',
  'h2',
  'h3',
  'h4',
  'summary',
  'pre',
  'td',
  'th',
  'caption',
  'section',
  'article',
  'header',
  'ul',
  'ol',
  'dl',
  'label',
  'button',
]);

interface MarkupNode {
  type: string;
  data?: string;
  tagName?: string;
  children?: MarkupNode[];
}

/** The text of the selection, with a space where a block element starts or ends. */
function text($: CheerioAPI, selector = ':root'): string {
  const parts: string[] = [];
  const walk = (node: MarkupNode): void => {
    if (node.type === 'text') parts.push(node.data ?? '');
    const block = node.tagName !== undefined && BLOCKS.has(node.tagName);
    if (block) parts.push(' ');
    for (const child of node.children ?? []) walk(child);
    if (block) parts.push(' ');
  };
  for (const node of $(selector).toArray() as unknown as MarkupNode[])
    walk(node);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Every attribute value in the markup, with its element and name. */
function attributes(
  $: CheerioAPI,
): { tag: string; name: string; value: string }[] {
  return $('*')
    .toArray()
    .flatMap((node) =>
      'attribs' in node
        ? Object.entries(node.attribs).map(([name, value]) => ({
            tag: node.tagName,
            name,
            value,
          }))
        : [],
    );
}

function markerAttributes(
  $: CheerioAPI,
  allow: (attribute: { tag: string; name: string }) => boolean = () => false,
): string[] {
  return attributes($)
    .filter((attribute) => !allow(attribute))
    .filter(({ value }) => MARKERS.some((marker) => value.includes(marker)))
    .map(({ tag, name }) => `${name} on <${tag}>`);
}

function render(node: ReactElement): CheerioAPI {
  return renderHtml(node);
}

function liveReport(
  view = makeReportView(),
  catalog = makeCatalogView('offer'),
) {
  return render(<Report view={view} catalog={catalog} />);
}

function hostileCatalog(): CatalogView {
  const sample = makeCatalogView('sample');
  if (sample.kind !== 'sample') throw new Error('expected a sample');
  return {
    ...sample,
    rows: sample.rows.map((row) => ({
      ...row,
      title: HOSTILE,
      handle: HOSTILE,
    })),
  };
}

function hiddenFields($: CheerioAPI, form: string): Record<string, string> {
  return Object.fromEntries(
    $(`${form} input[type="hidden"]`)
      .toArray()
      .map((input) => [
        $(input).attr('name') ?? '',
        $(input).attr('value') ?? '',
      ]),
  );
}

describe('Report', () => {
  it('has the sections in order, no h1 and no skipped heading level', () => {
    const $ = liveReport();
    expect($('article[data-ui="report"]')).toHaveLength(1);
    expect(
      $('h2')
        .toArray()
        .map((h) => $(h).text()),
    ).toEqual(H2_ORDER);
    expect($('h1')).toHaveLength(0);
    let previous = 1;
    for (const heading of $('h2, h3, h4, h5, h6').toArray()) {
      const level = Number(heading.tagName.slice(1));
      expect(level, $(heading).text()).toBeLessThanOrEqual(previous + 1);
      previous = level;
    }
    for (const section of $('article > section[aria-labelledby]').toArray()) {
      const id = $(section).attr('aria-labelledby');
      expect($(`[id="${id}"]`).is('h2')).toBe(true);
    }
  });

  it('gives every id once', () => {
    const $ = liveReport();
    const ids = $('[id]')
      .toArray()
      .map((node) => $(node).attr('id'));
    expect(ids.length).toBeGreaterThan(10);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('prints one check card with one pill and one stamp per check of the fix list, the Google list and the optional list', () => {
    const view = makeReportView();
    const $ = liveReport(view);
    const expected = [...view.fixList, ...view.google, ...view.optional].map(
      (check) => check.id,
    );
    const cards = $('[data-ui="check"]').toArray();
    expect(cards.map((card) => $(card).attr('data-check'))).toEqual(expected);
    for (const card of cards) {
      expect($(card).find('[data-ui="pill"]')).toHaveLength(1);
      expect($(card).find('[data-ui="stamp"]')).toHaveLength(1);
    }
  });

  it('shows the optional banner first, and leaves empty sections out', () => {
    const view = makeReportView({
      google: [],
      handled: [],
      optional: [],
      passed: [],
      notAssessed: [],
      notApplicable: [],
      fixList: [],
    });
    const $ = render(
      <Report
        view={view}
        catalog={makeCatalogView('none')}
        banner={<p data-ui="sample-banner">Sample</p>}
      />,
    );
    expect($('article > :first-child').is('[data-ui="sample-banner"]')).toBe(
      true,
    );
    expect(
      $('h2')
        .toArray()
        .map((h) => $(h).text()),
    ).toEqual([
      'Score',
      'What the bot received',
      'Fix list',
      'What Botside fetched',
      'Want these fixes done for you?',
    ]);
    expect(text($, '[data-ui="fix-list"]')).toContain(
      'Nothing in the checks that count toward the score needs fixing.',
    );
  });

  it('labels every control, gives every table a caption and every nav a distinct label', () => {
    const $ = liveReport(makeReportView(), makeCatalogView('sample'));
    for (const control of $('input, select, textarea').toArray()) {
      const input = $(control);
      if (input.attr('type') === 'hidden') continue;
      const id = input.attr('id');
      expect(
        (id !== undefined && $(`label[for="${id}"]`).length === 1) ||
          input.attr('aria-label') !== undefined,
      ).toBe(true);
    }
    for (const table of $('table').toArray()) {
      expect($(table).find('caption')).toHaveLength(1);
      const headers = $(table).find('th');
      expect(headers.length).toBeGreaterThan(0);
      for (const th of headers.toArray())
        expect($(th).attr('scope')).toBeTruthy();
    }
    const labels = $('nav')
      .toArray()
      .map((nav) => $(nav).attr('aria-label'));
    expect(labels.length).toBeGreaterThan(2);
    for (const label of labels) expect(label).toBeTruthy();
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('renders a hostile report inert', () => {
    const $ = render(
      <Report view={hostileReportView()} catalog={hostileCatalog()} />,
    );
    expect(inertProblems($)).toEqual([]);
    expect(markerAttributes($)).toEqual([]);
    expect(count($('article').text(), HOSTILE)).toBeGreaterThanOrEqual(20);
  });

  it('renders a hostile address inert in the fresh-scan and refusal panels', () => {
    for (const node of [
      <FreshScan key="fresh" url={HOSTILE} platform={null} />,
      <RefusalPanel
        key="refusal"
        code="invalid-url"
        message={HOSTILE}
        defaultUrl={HOSTILE}
      />,
    ]) {
      const $ = render(node);
      expect(inertProblems($)).toEqual([]);
      // The address goes back to Botside as the value of a form field, and only there.
      expect(
        markerAttributes(
          $,
          ({ tag, name }) => tag === 'input' && name === 'value',
        ),
      ).toEqual([]);
      expect($.root().text()).toContain(HOSTILE);
    }
  });
});

describe('ReportHeader', () => {
  it('names the page, the platform with its signals, the scan and the count', () => {
    const view = makeReportView();
    const $ = render(<ReportHeader view={view} />);
    const page = $('[data-ui="report-header"] dd a').first();
    expect(page.attr('href')).toBe(view.href);
    expect(page.attr('rel')).toBe('nofollow noopener');
    const all = text($);
    expect(all).toContain('Shopify, high confidence');
    expect(all).toContain('Detection signals');
    expect(
      $('[data-ui="disclosure"] li')
        .toArray()
        .map((li) => $(li).text()),
    ).toEqual(view.platform.signals);
    expect(all).toContain(
      '2026-12-06 10:00 UTC, from fra1 Prices and availability can differ by market.',
    );
    expect(all).toContain('13 of 18');
    expect(all).toContain('Product checks ran on a sampled product page:');
    expect($('nav[aria-label="Show fixes for"]')).toHaveLength(1);
    for (const label of ['Page', 'Platform', 'Scanned', 'Checks assessed']) {
      expect(
        $('dt')
          .toArray()
          .map((dt) => $(dt).text()),
      ).toContain(label);
    }
  });

  it('says when fixes are shown for another platform, and when no platform was detected', () => {
    const overridden = render(
      <ReportHeader
        view={makeReportView({
          platform: {
            shown: 'webflow',
            shownName: 'Webflow',
            overridden: true,
          },
        })}
      />,
    );
    expect(text(overridden)).toContain('Showing fixes for Webflow.');
    const plain = render(
      <ReportHeader
        view={makeReportView({
          region: null,
          href: null,
          samplePage: null,
          platform: {
            detected: 'html',
            detectedName: 'HTML',
            confidence: 'low confidence',
            shown: 'html',
            shownName: 'HTML',
            undetected: true,
          },
        })}
      />,
    );
    expect(text(plain)).toContain(
      'No platform detected: showing plain HTML fixes.',
    );
    // The header reads the view's flag, not the confidence label's text.
    const relabelled = render(
      <ReportHeader
        view={makeReportView({
          platform: {
            detected: 'html',
            detectedName: 'HTML',
            confidence: 'low confidence',
            undetected: false,
          },
        })}
      />,
    );
    expect(text(relabelled)).not.toContain('No platform detected');
    expect(text(plain)).not.toContain(', from');
    expect(text(plain)).not.toContain('sampled product page');
    expect(plain('[data-ui="report-header"] dd a')).toHaveLength(0);
  });
});

describe('ReportActions', () => {
  it('offers a re-scan form, the Markdown, the e-mail and printing in live mode', () => {
    const view = makeReportView();
    const $ = render(<ReportActions view={view} />);
    const form = $('form');
    expect(form).toHaveLength(1);
    expect(form.attr('method')).toBe('get');
    expect(form.attr('action')).toBe('/report');
    expect(hiddenFields($, 'form')).toEqual({ url: view.url, rescan: '1' });
    expect(form.find('button[type="submit"]').text()).toBe('Re-scan');
    expect(text($, '[data-ui="notice"]')).toContain(
      'You can re-scan in 30 seconds.',
    );
    const download = $('a').filter(
      (_, a) => $(a).text() === 'Download Markdown',
    );
    expect(download.attr('href')).toBe(view.actions.markdownHref);
    expect($('button[aria-label="Copy as Markdown"]')).toHaveLength(1);
    expect(text($)).toContain('E-mail for your client');
    const body = $('pre[data-ui="email-body"]');
    expect(body.text()).toBe(view.actions.email?.body);
    expect(text($)).toContain(view.actions.email?.subject ?? 'missing');
    expect($('[data-ui="print"]').text()).toBe('Print');
  });

  it('carries the platform into the re-scan only when it is set', () => {
    const view = makeReportView({
      actions: { rescan: { platform: 'wordpress' }, rescanWait: null },
    });
    const $ = render(<ReportActions view={view} />);
    expect(hiddenFields($, 'form')).toEqual({
      url: view.url,
      platform: 'wordpress',
      rescan: '1',
    });
    expect($('[data-ui="notice"]')).toHaveLength(0);
  });

  it('offers printing only in sample mode', () => {
    const $ = render(
      <ReportActions
        view={makeReportView({
          mode: 'sample',
          actions: {
            rescan: null,
            rescanWait: null,
            markdownHref: null,
            email: null,
          },
        })}
      />,
    );
    expect($('form')).toHaveLength(0);
    expect($('a')).toHaveLength(0);
    expect($('pre')).toHaveLength(0);
    expect($('[data-ui="print"]')).toHaveLength(1);
    // Printing by button needs JavaScript: without it the bar is hidden, not left empty.
    expect($('[data-ui="report-actions"]').attr('data-print-only')).toBe('');
    const live = render(<ReportActions view={makeReportView()} />);
    expect(live('[data-ui="report-actions"]').attr('data-print-only')).toBe(
      undefined,
    );
  });
});

describe('ScorePanel', () => {
  it('shows an assessable score in ink, with its parts and the count', () => {
    const $ = render(
      <ScorePanel score={makeReportView({ score: { capNote: null } }).score} />,
    );
    const panel = $('[data-ui="score"]');
    expect(panel.attr('data-assessable')).toBe('true');
    expect(text($, '[data-part="number"]')).toBe('49');
    expect($('[data-part="number"]').attr('class')).toContain('text-ink');
    const all = text($);
    expect(all).toContain('out of 100 for Reach and Read');
    expect(all).toContain('Reach 40');
    expect(all).toContain('Read 66');
    expect(all).toContain('13 of 18 checks assessed');
    expect(all).not.toContain('capped');
  });

  it('shows the cap note and a part that was not assessed', () => {
    const $ = render(
      <ScorePanel score={makeReportView({ score: { read: null } }).score} />,
    );
    expect(text($)).toContain(
      'The score is capped at 49 because a critical check failed.',
    );
    expect(text($)).toContain('Read not assessed');
  });

  it('says when a page is not assessable, and why', () => {
    const $ = render(
      <ScorePanel
        score={{
          assessable: false,
          reason: 'The page could not be fetched.',
          assessed: 2,
          total: 18,
        }}
      />,
    );
    expect($('[data-ui="score"]').attr('data-assessable')).toBe('false');
    expect(text($)).toContain('Not assessable');
    expect(text($)).toContain('The page could not be fetched.');
    expect(text($)).toContain('2 of 18 checks assessed');
    expect($('[data-part="number"]')).toHaveLength(0);
  });
});

describe('BotViewPanel', () => {
  it('shows the excerpt as text, its size and one chip per fact', () => {
    const view = makeReportView({ botView: { truncated: true } });
    const $ = render(<BotViewPanel view={view} />);
    expect($('[data-ui="bot-panel"]').attr('aria-label')).toBe(
      'Page text as the bot received it',
    );
    expect(text($, '[data-part="title"]')).toBe(view.host);
    expect(text($, '[data-part="meta"]')).toContain('182 words');
    expect(text($, '[data-part="meta"]')).toContain('61.2 KB');
    expect($('pre[data-part="excerpt"]').text()).toBe(view.botView.excerpt);
    expect(text($)).toContain(
      `Excerpt cut at ${POLICY.botViewChars} characters.`,
    );
    expect($('[data-ui="chip"]')).toHaveLength(4);
  });

  it('counts one word in the singular', () => {
    const one = render(
      <BotViewPanel view={makeReportView({ botView: { wordCount: 1 } })} />,
    );
    expect(text(one, '[data-part="meta"]')).toContain('1 word');
    expect(text(one, '[data-part="meta"]')).not.toContain('1 words');
    const many = render(
      <BotViewPanel view={makeReportView({ botView: { wordCount: 891 } })} />,
    );
    expect(text(many, '[data-part="meta"]')).toContain('891 words');
  });

  it('says when no text could be read', () => {
    const $ = render(
      <BotViewPanel view={makeReportView({ botView: { excerpt: '' } })} />,
    );
    expect(text($)).toContain(
      'Botside could not read any text from this page.',
    );
    expect($('pre[data-part="excerpt"]')).toHaveLength(0);
    expect(text($)).not.toContain('Excerpt cut');
  });
});

describe('CheckCard and FixCard', () => {
  it('prints a fix with its tabs, its snippet and its caveats', () => {
    const view = makeReportView();
    const $ = liveReport(view);
    const fix = $('[data-ui="fix"][data-fix="robots-ai-rules"]');
    expect(fix.attr('id')).toBe('fix-robots-ai-rules');
    expect(fix.find('h4').first().text()).toBe(
      'Fix: Let AI search crawlers through robots.txt',
    );
    expect(text($, '[data-fix="robots-ai-rules"]')).toContain(
      'A few minutes · For the site owner',
    );
    expect(fix.find('[data-ui="tabs"] li')).toHaveLength(5);
    expect(fix.find('[data-ui="snippet"] [data-ui="code-block"]')).toHaveLength(
      1,
    );
    expect(fix.find('[data-ui="code-block"]').attr('aria-label')).toBe(
      `Shopify version of ${FIX_META['robots-ai-rules'].title}`,
    );
    expect(fix.find('[data-part="caveats"] li')).toHaveLength(2);
    // The fix title is an h4, so its caveat heading is an h5.
    expect(fix.find('[data-part="caveats"] h5').text()).toBe(
      'Before you use this',
    );
    expect(fix.find('[data-part="caveats"] h4')).toHaveLength(0);
  });

  it('links a check to a fix printed above it', () => {
    const $ = liveReport();
    const card = $('[data-check="read.reviews-visible"]');
    const link = card.find('a[href="#fix-robots-ai-rules"]');
    expect(link).toHaveLength(1);
    expect(text($, '[data-check="read.reviews-visible"]')).toContain(
      'Fix: see Let AI search crawlers through robots.txt above.',
    );
  });

  it('says when a fix has no version for the platform', () => {
    const $ = render(
      <FixCard fix={makeFixView({ snippet: null, platformName: 'Webflow' })} />,
    );
    expect(text($)).toContain('There is no Webflow version of this fix.');
    expect($('[data-ui="snippet"], [data-ui="code-block"], pre')).toHaveLength(
      0,
    );
  });

  it('shows the parts of a check', () => {
    const check = makeCheckView({
      appliesTo: 'Checked on the sampled product page.',
      managedNote: 'Shopify writes this file.',
    });
    const $ = render(<CheckCard check={check} />);
    const card = $('article[data-ui="check"]');
    expect(card.attr('id')).toBe('check-reach-robots-ai');
    expect(card.attr('data-status')).toBe('fail');
    expect(card.find('h3').text()).toBe(check.title);
    const all = text($);
    for (const part of [
      check.summary,
      check.appliesTo ?? '',
      check.managedNote ?? '',
      check.weightNote,
      check.evidence.scope,
      'Details',
      'Blocked',
      'GPTBot, ClaudeBot, PerplexityBot',
      'Why this is checked, and sources',
    ]) {
      expect(all).toContain(part);
    }
    expect(card.find('[data-part="detail-status"]').attr('data-status')).toBe(
      'fail',
    );
    expect(
      card
        .find('a')
        .filter((_, a) => $(a).text() === 'How this check works')
        .attr('href'),
    ).toBe('/checks/reach.robots-ai');
    expect(card.find('[data-ui="sources"] li')).toHaveLength(1);
  });

  it('FixList says when there is nothing to fix', () => {
    expect(
      text(render(<FixList checks={[]} scored={true} unassessed={0} />)),
    ).toBe('Nothing in the checks that count toward the score needs fixing.');
  });

  it('FixList with no score says what an empty list covers, and where the rest is', () => {
    const unscored = makeReportView({
      score: { assessable: false, reason: 'No page.', assessed: 4, total: 6 },
      fixList: [],
      notAssessed: [makeCheckView(), makeCheckView({ id: 'read.raw-text' })],
    });
    const $ = render(
      <Report view={unscored} catalog={makeCatalogView('none')} />,
    );
    const list = text($, '[data-ui="fix-list"]');
    expect(list).toBe(
      'With no score, this list covers only the scored checks Botside could complete, and none of them needs fixing.' +
        ` The checks it could not complete are listed under "${ROLL_TITLES['not-assessed']}".`,
    );
    expect(list).not.toContain('Nothing in the checks');
  });

  it('FixList with no score and nothing not assessed says the first sentence alone', () => {
    expect(
      text(render(<FixList checks={[]} scored={false} unassessed={0} />)),
    ).toBe(
      'With no score, this list covers only the scored checks Botside could complete, and none of them needs fixing.',
    );
  });

  it('FixList with no score and checks to fix shows the cards and neither sentence', () => {
    const check = makeCheckView();
    const $ = render(
      <FixList checks={[check]} scored={false} unassessed={2} />,
    );
    expect($('[data-ui="check"]')).toHaveLength(1);
    expect(text($)).not.toContain('With no score');
    expect(text($)).not.toContain('could not complete');
    expect(text($)).not.toContain('Nothing in the checks');
  });
});

describe('the other sections', () => {
  it('GooglePanel shows the verdict, the two lists and the checks', () => {
    const view = makeReportView();
    const $ = render(<GooglePanel view={view} />);
    expect($('[data-part="verdict"]').attr('data-state')).toBe('not-eligible');
    const all = text($);
    expect(all).toContain('Not eligible for merchant listings');
    expect(all).toContain('This panel is not part of the score.');
    expect(all).toContain('Required and missing: Price above zero Currency');
    expect(all).toContain('Recommended and absent: Brand GTIN, MPN or SKU');
    expect($('[data-ui="check"]')).toHaveLength(view.google.length);
    const empty = render(
      <GooglePanel
        view={makeReportView({
          googleVerdict: { missingRequired: [], missingRecommended: [] },
        })}
      />,
    );
    expect(text(empty)).not.toContain('Required and missing');
    expect(text(empty)).not.toContain('Recommended and absent');
  });

  it('HandledList and OptionalList show their checks, and nothing for none', () => {
    const view = makeReportView();
    const handled = render(<HandledList checks={view.handled} />);
    expect(text(handled)).toContain('Shopify generates the store sitemap.');
    expect(text(handled)).toContain(view.handled[0].summary);
    const optional = render(<OptionalList checks={view.optional} />);
    expect(text(optional)).toContain(
      'Nothing in this section counts toward the score. The evidence for each item is early or negative, and its stamp says which.',
    );
    expect(optional('[data-ui="check"]')).toHaveLength(1);
    expect(HandledList({ checks: [] })).toBeNull();
    expect(OptionalList({ checks: [] })).toBeNull();
  });

  it('CheckRoll names its kind and count, opens the unassessed one, and is null when empty', () => {
    const view = makeReportView();
    const passed = render(<CheckRoll kind="passed" checks={view.passed} />);
    expect(text(passed, 'summary')).toBe('Passed (3)');
    expect(passed('details').attr('open')).toBeUndefined();
    expect(text(passed)).toContain(view.passed[2].summary);
    const unassessed = render(
      <CheckRoll kind="not-assessed" checks={view.notAssessed} />,
    );
    expect(text(unassessed, 'summary')).toBe('Could not be assessed (1)');
    expect(unassessed('details').attr('open')).toBeDefined();
    const na = render(
      <CheckRoll kind="not-applicable" checks={view.notApplicable} />,
    );
    expect(text(na, 'summary')).toBe('Not applicable (1)');
    expect(CheckRoll({ kind: 'passed', checks: [] })).toBeNull();
  });

  it('FooterCta names the author and links to the hire page', () => {
    const view = makeReportView();
    const $ = render(<FooterCta hire={view.hire} />);
    expect($('[data-ui="footer-cta"] h2').text()).toBe(
      'Want these fixes done for you?',
    );
    expect(text($)).toContain(
      `Botside is built by ${AUTHOR.name}, a web developer who works on Shopify, Webflow, WordPress and Next.js sites.`,
    );
    const link = $('a[data-ui="button"]');
    expect(link.text()).toBe('Hire the author');
    expect(link.attr('href')).toBe(AUTHOR.hireUrl);
    expect(link.attr('data-variant')).toBe('primary');
  });
});

describe('CatalogSection', () => {
  it('offers the sample with a POST form', () => {
    const $ = render(<CatalogSection catalog={makeCatalogView('offer')} />);
    const section = $('[data-ui="catalog"]');
    expect(section.attr('data-state')).toBe('offer');
    expect(text($)).toContain(
      `Shopify stores publish product data at /products.json. Botside can read up to ${POLICY.catalogProducts} products and list the gaps: thin descriptions, single images, missing SKUs, vendors and product types, and barcodes for the first ${POLICY.catalogDetails}.`,
    );
    expect(text($)).toContain(
      `Uses up to ${POLICY.catalogRequests} fetches, each following at most ${POLICY.maxRedirects} redirects, and counts as one scan.`,
    );
    const form = $('form');
    expect(form.attr('method')).toBe('post');
    expect(form.attr('action')).toBe('/api/catalog');
    expect(hiddenFields($, 'form')).toEqual({
      url: 'https://lumen-candle.example/',
    });
    expect(form.find('button[type="submit"]').text()).toBe(
      "Sample this store's product data",
    );
    const withPlatform = render(
      <CatalogSection
        catalog={{
          kind: 'offer',
          url: 'https://a.example/',
          platform: 'shopify',
        }}
      />,
    );
    expect(hiddenFields(withPlatform, 'form')).toEqual({
      url: 'https://a.example/',
      platform: 'shopify',
    });
  });

  it('shows a sample as a sortable table', () => {
    const catalog = makeCatalogView('sample');
    if (catalog.kind !== 'sample') throw new Error('expected a sample');
    const $ = render(<CatalogSection catalog={catalog} />);
    expect($('[data-ui="catalog"]').attr('data-state')).toBe('sample');
    expect(text($)).toContain(catalog.summary);
    expect(text($)).toContain('Read 2026-12-06 10:00 UTC.');
    expect(text($)).not.toContain('these are the first');
    const region = $('[role="region"]');
    expect(region.attr('tabindex')).toBe('0');
    expect(region.attr('aria-label')).toBeTruthy();
    expect(region.find('table caption')).toHaveLength(1);
    expect(
      $('thead th')
        .toArray()
        .map((th) => $(th).text()),
    ).toEqual([
      'Product',
      'Description words',
      'Images',
      'SKU',
      'Vendor',
      'Type',
      'Barcode',
      'Gaps',
    ]);
    expect($('thead th a')).toHaveLength(4);
    expect($('thead th[aria-sort]')).toHaveLength(1);
    expect($('thead th[aria-sort]').attr('aria-sort')).toBe('descending');
    expect($('thead th a').first().attr('href')).toBe(
      catalog.sort?.hrefs.title,
    );
    const title = $('tbody tr').first().find('a');
    expect(title.text()).toBe('Amber Glow Candle');
    expect(title.attr('rel')).toBe('nofollow noopener');
    const trimmer = text($, 'tbody tr:nth-child(2)');
    expect(trimmer).toContain('missing');
    expect(trimmer).toContain('thin description');
    const trio = text($, 'tbody tr:nth-child(3)');
    expect(trio).toContain('not read');
    expect(trio).toContain('not checked: a variant without a SKU');
    expect(
      $('a')
        .filter((_, a) => $(a).text() === 'Download CSV')
        .attr('href'),
    ).toBe(catalog.csvHref);
  });

  it('sorts by title ascending, says when the store has more, and leaves out what is null', () => {
    const catalog = makeCatalogView('sample');
    if (catalog.kind !== 'sample' || catalog.sort === null)
      throw new Error('expected a sample');
    const sorted = render(
      <CatalogSection
        catalog={{
          ...catalog,
          atLimit: true,
          sort: { ...catalog.sort, key: 'title' },
        }}
      />,
    );
    expect(sorted('thead th[aria-sort]').text()).toBe('Product');
    expect(sorted('thead th[aria-sort]').attr('aria-sort')).toBe('ascending');
    expect(text(sorted)).toContain(
      `The store lists at least ${POLICY.catalogProducts} products; these are the first.`,
    );
    const plain = render(
      <CatalogSection catalog={{ ...catalog, sort: null, csvHref: null }} />,
    );
    expect(plain('thead a')).toHaveLength(0);
    expect(plain('thead th[aria-sort]')).toHaveLength(0);
    expect(text(plain)).not.toContain('Download CSV');
  });

  it('shows the unavailable summary, the refusal with the offer form, and nothing for none', () => {
    const unavailable = render(
      <CatalogSection catalog={makeCatalogView('unavailable')} />,
    );
    expect(unavailable('[data-ui="catalog"]').attr('data-state')).toBe(
      'unavailable',
    );
    expect(text(unavailable)).toContain(
      "Botside could not read this store's public product data.",
    );
    expect(unavailable('form')).toHaveLength(0);
    const refused = render(
      <CatalogSection catalog={makeCatalogView('refused')} />,
    );
    expect(refused('[data-ui="catalog"]').attr('data-state')).toBe('refused');
    expect(text(refused, '[data-ui="notice"]')).toContain(
      CATALOG_NOTICES['rate-limited'],
    );
    expect(refused('form').attr('action')).toBe('/api/catalog');
    expect(CatalogSection({ catalog: makeCatalogView('none') })).toBeNull();
  });
});

describe('FetchLog and FetchRow', () => {
  const rows = makeReportView().fetches;

  it('counts the fetches that were sent', () => {
    const $ = render(<FetchLog rows={rows} />);
    expect(text($, 'summary')).toBe('What Botside fetched (6 fetches)');
    const one = rows.filter((row) => row.state === 'done').slice(0, 1);
    expect(text(render(<FetchLog rows={one} />), 'summary')).toBe(
      'What Botside fetched (1 fetch)',
    );
    expect(
      $('ol[data-ui="fetch-rows"] > li[data-ui="fetch-row"]'),
    ).toHaveLength(rows.length);
  });

  it('lists every product page read for the sample, each row once', () => {
    const product = (label: string, url: string): FetchRowView => ({
      id: 'productPage',
      label,
      state: 'done',
      url,
      outcome: 'HTTP 200',
      time: '120 ms',
      size: '4 KB',
    });
    const both = [
      product(
        'Sampled product page (passed over: noindex)',
        'https://shop.example/products/hidden-bundle',
      ),
      product('Sampled product page', 'https://shop.example/products/mug'),
    ];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const $ = render(<FetchLog rows={both} />);
      expect(text($, 'summary')).toBe('What Botside fetched (2 fetches)');
      expect($('li[data-ui="fetch-row"]')).toHaveLength(2);
      expect(text($)).toContain('Sampled product page (passed over: noindex)');
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });

  it('renders each state', () => {
    const states: FetchRowView['state'][] = [
      'pending',
      'done',
      'failed',
      'skipped',
    ];
    for (const state of states) {
      const row: FetchRowView = {
        id: 'robots',
        label: 'robots.txt',
        state,
        url:
          state === 'skipped'
            ? null
            : 'https://lumen-candle.example/robots.txt',
        outcome: `outcome ${state}`,
        time: state === 'done' ? '12 ms' : null,
        size: state === 'done' ? '1.2 KB' : null,
      };
      const $ = render(<FetchRow row={row} />);
      const li = $('li[data-ui="fetch-row"]');
      expect(li.attr('data-state')).toBe(state);
      expect(li.attr('data-row')).toBe('robots');
      expect(text($)).toContain('robots.txt');
      expect(text($)).toContain(`outcome ${state}`);
      expect($('a')).toHaveLength(0);
      if (state === 'done') {
        expect(text($)).toContain('12 ms');
        expect(text($)).toContain('1.2 KB');
        expect(text($)).toContain('https://lumen-candle.example/robots.txt');
      }
    }
  });
});

describe('the panels outside a report', () => {
  function oneGetForm($: CheerioAPI) {
    const forms = $('form');
    expect(forms).toHaveLength(1);
    expect(forms.attr('method')).toBe('get');
    expect(forms.attr('action')).toBe('/report');
    expect(forms.find('button[type="submit"]')).toHaveLength(1);
    return forms;
  }

  it('FreshScan asks before scanning', () => {
    const url = 'https://lumen-candle.example/';
    const $ = render(<FreshScan url={url} platform={null} />);
    expect($('section[data-ui="fresh-scan"]')).toHaveLength(1);
    expect($('h2').text()).toBe('No report is cached for this address');
    const all = text($);
    expect(all).toContain(url);
    expect(all).toContain(
      'Botside scans only when you ask from this page, so link previews and crawlers cannot make it fetch a site.',
    );
    expect(all).toContain(
      'If this button brings you back here, your browser does not send the Fetch Metadata and Referer headers Botside needs. Use a current browser with its default privacy settings.',
    );
    const form = oneGetForm($);
    expect(form.find('button').text()).toBe('Run a fresh scan');
    expect(hiddenFields($, 'form')).toEqual({ url });
    const withPlatform = render(<FreshScan url={url} platform="nextjs" />);
    expect(hiddenFields(withPlatform, 'form')).toEqual({
      url,
      platform: 'nextjs',
    });
  });

  it('RefusalPanel shows the message and the address form', () => {
    const $ = render(
      <RefusalPanel
        code="busy"
        message="Botside is busy."
        defaultUrl="lumen-candle.example"
      />,
    );
    expect($('section[data-ui="refusal"]').attr('data-code')).toBe('busy');
    expect(text($)).toContain('Botside is busy.');
    oneGetForm($);
    expect($('input[name="url"]').attr('value')).toBe('lumen-candle.example');
  });

  it('EmptyState asks for an address', () => {
    const $ = render(<EmptyState />);
    expect($('[data-ui="empty-state"]')).toHaveLength(1);
    expect(text($)).toContain(
      'Enter the address of a page to see what an AI crawler receives from it.',
    );
    oneGetForm($);
  });

  it('none of them renders an h1', () => {
    for (const node of [
      <EmptyState key="e" />,
      <FreshScan key="f" url="https://a.example/" platform={null} />,
      <RefusalPanel key="r" code="busy" message="x" />,
    ]) {
      expect(render(node)('h1')).toHaveLength(0);
    }
  });
});

describe('the summary', () => {
  const URL_ = 'https://lumen-candle.example/';
  const OFFER: SummaryView = {
    kind: 'offer',
    url: URL_,
    platform: null,
    usesModel: true,
  };
  const OFFER_WITH_MODEL =
    'Botside can ask an AI model to put these results into a few plain sentences. The model receives the check results only: no text from this page and not its address.';
  const SMALL_PRINT_WITH_MODEL = `This can take up to ${String(POLICY.summaryTimeoutSeconds)} seconds. The summary is kept with the report.`;

  function withSummary(summary?: SummaryView): CheerioAPI {
    return render(
      <Report
        view={makeReportView()}
        catalog={makeCatalogView('offer')}
        summary={summary}
      />,
    );
  }

  function h2s($: CheerioAPI): string[] {
    return $('h2')
      .toArray()
      .map((h) => $(h).text());
  }

  function printHidden($: CheerioAPI): boolean {
    return $('[data-ui="summary"]').parents('.print\\:hidden').length > 0;
  }

  it('is left out without a summary and when it is none', () => {
    for (const summary of [undefined, { kind: 'none' } as const]) {
      const $ = withSummary(summary);
      expect($('[data-ui="summary"]')).toHaveLength(0);
      expect($('#summary')).toHaveLength(0);
      expect(h2s($)).toEqual(H2_ORDER);
    }
    expect(SummarySection({ summary: { kind: 'none' } })).toBeNull();
  });

  it('offers a summary with a POST form between the score and the bot view, not printed', () => {
    const $ = withSummary(OFFER);
    const order = h2s($);
    expect(order.slice(0, 3)).toEqual([
      'Score',
      'Summary',
      'What the bot received',
    ]);
    expect(order.filter((title) => title !== 'Summary')).toEqual(H2_ORDER);
    const section = $('[data-ui="summary"]');
    expect(section.attr('data-state')).toBe('offer');
    expect(section.closest('section').attr('id')).toBe('summary');
    const forms = $('form[method="post"][action="/api/explain"]');
    expect(forms).toHaveLength(1);
    expect(hiddenFields($, 'form[action="/api/explain"]')).toEqual({
      url: URL_,
    });
    expect(forms.find('button[type="submit"]').text()).toBe('Write a summary');
    expect(text($, '[data-ui="summary"]')).toContain(OFFER_WITH_MODEL);
    expect(text($, '[data-ui="summary"]')).toContain(SMALL_PRINT_WITH_MODEL);
    expect(printHidden($)).toBe(true);

    const withPlatform = withSummary({ ...OFFER, platform: 'shopify' });
    expect(hiddenFields(withPlatform, 'form[action="/api/explain"]')).toEqual({
      url: URL_,
      platform: 'shopify',
    });
  });

  it('offers a summary without naming a model when there is none', () => {
    const $ = render(
      <SummarySection summary={{ ...OFFER, usesModel: false }} />,
    );
    const words = text($);
    expect(words).toContain(
      'Botside can put these results into a few plain sentences.',
    );
    expect(words).toContain('The summary is kept with the report.');
    expect(words).not.toContain('AI model');
    expect(words).not.toContain('seconds');
  });

  it('shows a summary from a model with its note and its model, printed', () => {
    const $ = withSummary({
      kind: 'summary',
      text: 'A plain summary.',
      source: 'model',
      model: 'test/model',
    });
    const section = $('[data-ui="summary"]');
    expect(section.attr('data-state')).toBe('summary');
    expect($('[data-part="text"]').text()).toBe('A plain summary.');
    expect(text($, '[data-ui="summary"]')).toContain(
      SUMMARY_SOURCE_NOTES.model,
    );
    expect(text($, '[data-ui="summary"]')).toContain('Model: test/model');
    expect(section.find('form')).toHaveLength(0);
    expect(printHidden($)).toBe(false);
    expect(h2s($).slice(0, 3)).toEqual([
      'Score',
      'Summary',
      'What the bot received',
    ]);
  });

  it('shows the fallback with its note and no model line', () => {
    const $ = render(
      <SummarySection
        summary={{
          kind: 'summary',
          text: 'Botside scored this page.',
          source: 'fallback',
          model: null,
        }}
      />,
    );
    expect(text($)).toContain(SUMMARY_SOURCE_NOTES.fallback);
    expect(text($)).not.toContain('Model:');
  });

  it('shows a refusal in a notice, then the offer', () => {
    const $ = withSummary({
      kind: 'refused',
      message: SUMMARY_NOTICES['rate-limited'],
      url: URL_,
      platform: 'webflow',
      usesModel: true,
    });
    const section = $('[data-ui="summary"]');
    expect(section.attr('data-state')).toBe('refused');
    const notice = section.find('[data-ui="notice"]');
    expect(notice).toHaveLength(1);
    expect(notice.text()).toContain(SUMMARY_NOTICES['rate-limited']);
    expect(notice.nextAll('form').length).toBe(1);
    expect(hiddenFields($, 'form[action="/api/explain"]')).toEqual({
      url: URL_,
      platform: 'webflow',
    });
    expect(printHidden($)).toBe(true);
  });

  it('renders hostile text inert, as text', () => {
    const summary = render(
      <SummarySection
        summary={{
          kind: 'summary',
          text: HOSTILE,
          source: 'model',
          model: HOSTILE,
        }}
      />,
    );
    expect(inertProblems(summary)).toEqual([]);
    expect(summary('[data-part="text"]').text()).toBe(HOSTILE);
    expect(summary.root().text()).toContain(`Model: ${HOSTILE}`);

    const refused = render(
      <SummarySection
        summary={{
          kind: 'refused',
          message: HOSTILE,
          url: HOSTILE,
          platform: null,
          usesModel: true,
        }}
      />,
    );
    expect(inertProblems(refused)).toEqual([]);
    expect(
      markerAttributes(
        refused,
        ({ tag, name }) => tag === 'input' && name === 'value',
      ),
    ).toEqual([]);
    expect(refused.root().text()).toContain(HOSTILE);
  });

  it('keeps heading levels and ids sound with the section present', () => {
    for (const summary of [
      OFFER,
      {
        kind: 'summary',
        text: 'A plain summary.',
        source: 'fallback',
        model: null,
      } as const,
    ]) {
      const $ = withSummary(summary);
      let previous = 1;
      for (const heading of $('h2, h3, h4, h5, h6').toArray()) {
        const level = Number(heading.tagName.slice(1));
        expect(level, $(heading).text()).toBeLessThanOrEqual(previous + 1);
        previous = level;
      }
      const ids = $('[id]')
        .toArray()
        .map((node) => $(node).attr('id'));
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain('summary');
    }
  });
});
