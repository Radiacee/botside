import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTHOR } from '@/lib/config';
import { SOURCES } from '@/lib/data/sources';
import { highlight } from '@/lib/highlight';
import { PLATFORMS, type SourceId } from '@/lib/ids';
import { EVIDENCE_LABELS, STATUS_LABELS } from '@/lib/report/labels';
import type {
  HighlightedCode,
  PlatformTab,
  SnippetView,
  SourceView,
} from '@/lib/report/view-types';
import type { EvidenceLevel, FactState, Status } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import { makeFixView } from '@/test/helpers/report-view';
import { BotPanel } from './bot-panel';
import { ButtonLink, SubmitButton } from './button';
import { Cite } from './cite';
import { CodeBlock } from './code-block';
import { CopyButton } from './copy-button';
import { Disclosure } from './disclosure';
import { FactChip } from './fact-chip';
import { Notice } from './notice';
import { PageShell } from './page-shell';
import { PlatformTabs, usesClientLink } from './platform-tabs';
import { PrintButton } from './print-button';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import { SnippetBlock } from './snippet';
import { SourceList } from './source-list';
import { Stamp } from './stamp';
import { StatusPill } from './status-pill';
import { UrlForm } from './url-form';

const LEVELS: EvidenceLevel[] = ['required', 'strong', 'emerging', 'unproven'];
const STATUSES: Status[] = ['pass', 'warn', 'fail', 'info', 'na', 'unknown'];
const FACT_STATES: FactState[] = ['found', 'jsonld-only', 'missing', 'unknown'];
const FOOTNOTE =
  '† Known from a search summary of this page; it is being re-checked against the page itself.';

function plain(code: string, lang: HighlightedCode['lang']): HighlightedCode {
  const escaped = code
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return {
    lang,
    code,
    html: `<pre class="shiki botside" tabindex="0"><code>${escaped}</code></pre>`,
  };
}

function sourceView(id: SourceId): SourceView {
  const { title, publisher, url, confidence } = SOURCES[id];
  return { id, title, publisher, url, searchLevel: confidence === 'search' };
}

function tabsOf(count: number): PlatformTab[] {
  return PLATFORMS.slice(0, count).map((platform, index) => ({
    platform,
    label: platform.toUpperCase(),
    href: `/report?url=x&platform=${platform}`,
    current: index === 1,
    detected: index === 0,
  }));
}

const INSTRUCTIONS: SnippetView = {
  kind: 'instructions',
  platform: 'webflow',
  steps: [
    [
      { kind: 'text', text: 'Open ' },
      { kind: 'code', text: 'Site settings' },
      { kind: 'text', text: ', then SEO.' },
    ],
    [{ kind: 'text', text: 'Paste the rules below.' }],
    [{ kind: 'text', text: 'Publish the site.' }],
  ],
  blocks: [plain('User-agent: *\nAllow: /\n', 'txt'), plain('{}', 'json')],
  caveats: [],
};

describe('Stamp', () => {
  it.each(LEVELS)('shows the %s level as a stamp', (level) => {
    const $ = renderHtml(<Stamp level={level} />);
    const stamp = $('[data-ui="stamp"]');
    expect(stamp).toHaveLength(1);
    expect(stamp.attr('data-level')).toBe(level);
    expect(stamp.find('[data-part="level"]').text()).toBe(
      EVIDENCE_LABELS[level],
    );
    expect(stamp.find('[data-part="scope"]')).toHaveLength(0);
  });

  it('shows the scope beside the level when one is given', () => {
    const $ = renderHtml(<Stamp level="strong" scope="On the HTML it gets." />);
    expect($('[data-part="scope"]').text()).toBe('On the HTML it gets.');
    expect($('[data-ui="stamp"]').text()).toContain('STRONG');
  });
});

describe('StatusPill', () => {
  it.each(STATUSES)('shows %s with a word and a hidden glyph', (status) => {
    const $ = renderHtml(<StatusPill status={status} />);
    const pill = $('[data-ui="pill"]');
    expect(pill.attr('data-status')).toBe(status);
    expect(pill.text()).toContain(STATUS_LABELS[status]);
    const glyph = pill.find('[data-part="glyph"]');
    expect(glyph).toHaveLength(1);
    expect(glyph.attr('aria-hidden')).toBe('true');
    expect(glyph.text().trim()).not.toBe('');
  });
});

describe('BotPanel', () => {
  it('is a labelled section with a title, meta items and a focusable body', () => {
    const $ = renderHtml(
      <BotPanel label="What the bot sees" title="GET /" meta={['200', '61 KB']}>
        <p>Body text</p>
      </BotPanel>,
    );
    const panel = $('section[data-ui="bot-panel"]');
    expect(panel).toHaveLength(1);
    expect(panel.attr('aria-label')).toBe('What the bot sees');
    expect(panel.text()).toContain('GET /');
    expect(
      panel
        .find('[data-part="meta"] li')
        .map((_, li) => $(li).text())
        .get(),
    ).toEqual(['200', '61 KB']);
    const body = panel.find('[data-part="body"]');
    expect(body).toHaveLength(1);
    expect(body.attr('tabindex')).toBe('0');
    expect(body.text()).toBe('Body text');
    expect(panel.attr('data-motion')).toBeUndefined();
  });

  it.each(['scan', 'type'] as const)(
    'carries data-motion="%s" when asked',
    (motion) => {
      const $ = renderHtml(
        <BotPanel label="L" title="T" motion={motion}>
          x
        </BotPanel>,
      );
      expect($('[data-ui="bot-panel"]').attr('data-motion')).toBe(motion);
    },
  );

  it('renders no meta list without meta items', () => {
    const $ = renderHtml(
      <BotPanel label="L" title="T">
        x
      </BotPanel>,
    );
    expect($('[data-part="meta"]')).toHaveLength(0);
  });
});

describe('CodeBlock', () => {
  it('holds the highlighted pre unescaped, the language and a copy button', () => {
    const $ = renderHtml(
      <CodeBlock code={plain('a < b', 'tsx')} label="Example code" />,
    );
    const block = $('[data-ui="code-block"]');
    expect(block.attr('data-lang')).toBe('tsx');
    expect(block.find('pre.shiki')).toHaveLength(1);
    expect(block.find('pre.shiki').text()).toBe('a < b');
    expect(block.find('[data-part="name"]').text()).toBe('tsx');
    const copy = block.find('[data-ui="copy"] button');
    expect(copy).toHaveLength(1);
    expect(copy.attr('aria-label')).toBeTruthy();
  });

  it('names the file when it has one', () => {
    const $ = renderHtml(
      <CodeBlock
        code={plain('x', 'liquid')}
        filename="templates/robots.txt.liquid"
        label="robots.txt template"
      />,
    );
    expect($('[data-part="name"]').text()).toBe('templates/robots.txt.liquid');
  });

  it('shows hostile code from the highlighter as inert text', async () => {
    const code: HighlightedCode = {
      lang: 'liquid',
      code: HOSTILE,
      html: await highlight(HOSTILE, 'liquid'),
    };
    const $ = renderHtml(<CodeBlock code={code} label={HOSTILE} />);
    expect(inertProblems($)).toEqual([]);
    expect($('pre.shiki').text()).toBe(HOSTILE);
  });
});

describe('CopyButton and PrintButton', () => {
  it('render a labelled button with a status for the copy', () => {
    const $ = renderHtml(<CopyButton label="Copy the code" text="abc" />);
    const copy = $('[data-ui="copy"]');
    expect(copy.find('button[type="button"]').attr('aria-label')).toBe(
      'Copy the code',
    );
    expect(copy.find('[role="status"]')).toHaveLength(1);
  });

  it('render the print button with its label', () => {
    const $ = renderHtml(<PrintButton label="Print this report" />);
    const button = $('button[data-ui="print"]');
    expect(button.attr('type')).toBe('button');
    expect(button.text()).toBe('Print this report');
  });
});

describe('PlatformTabs', () => {
  it('is a labelled nav with one link per tab, one current and one detected', () => {
    const tabs = tabsOf(5);
    const $ = renderHtml(<PlatformTabs tabs={tabs} label="Platform" />);
    const nav = $('nav[data-ui="tabs"]');
    expect(nav.attr('aria-label')).toBe('Platform');
    const links = nav.find('a');
    expect(links.map((_, a) => $(a).attr('href')).get()).toEqual(
      tabs.map((tab) => tab.href),
    );
    expect(nav.find('a[aria-current="true"]')).toHaveLength(1);
    expect(nav.find('a[aria-current="true"]').attr('href')).toBe(tabs[1].href);
    const detected = links.filter((_, a) => $(a).text().includes('detected'));
    expect(detected).toHaveLength(1);
    expect(detected.attr('href')).toBe(tabs[0].href);
  });

  it('uses next/link only for a sample report or another static page', () => {
    expect(usesClientLink('/report/sample/shopify-store/wordpress')).toBe(true);
    expect(usesClientLink('/methodology')).toBe(true);
    expect(usesClientLink('/report?url=x&platform=html')).toBe(false);
    expect(usesClientLink('/report')).toBe(false);
    expect(usesClientLink('/report#fix-a')).toBe(false);
    expect(usesClientLink('/reports')).toBe(false);
    expect(usesClientLink('https://a.example/')).toBe(false);
    expect(usesClientLink('#fix-a')).toBe(false);
  });

  it('links a sample-report tab to its path', () => {
    const tabs = tabsOf(2).map((tab) => ({
      ...tab,
      href: `/report/sample/shopify-store/${tab.platform}`,
    }));
    const $ = renderHtml(<PlatformTabs tabs={tabs} label="Platform" />);
    expect(
      $('a')
        .map((_, a) => $(a).attr('href'))
        .get(),
    ).toEqual(tabs.map((tab) => tab.href));
  });

  it('renders nothing for a single tab', () => {
    expect(PlatformTabs({ tabs: tabsOf(1), label: 'Platform' })).toBeNull();
    expect(PlatformTabs({ tabs: [], label: 'Platform' })).toBeNull();
  });
});

describe('Disclosure', () => {
  it.each([true, false])('is a details element, open: %s', (open) => {
    const $ = renderHtml(
      <Disclosure summary="More" open={open}>
        <p>Inside</p>
      </Disclosure>,
    );
    const details = $('details[data-ui="disclosure"]');
    expect(details.find('summary').text()).toBe('More');
    expect(details.attr('open') !== undefined).toBe(open);
    expect(details.text()).toContain('Inside');
  });

  it('is closed by default', () => {
    const $ = renderHtml(<Disclosure summary="More">x</Disclosure>);
    expect($('details').attr('open')).toBeUndefined();
  });
});

describe('SnippetBlock', () => {
  it('shows a code snippet as a code block with its caveats', () => {
    const snippet = makeFixView().snippet!;
    const $ = renderHtml(<SnippetBlock snippet={snippet} label="robots.txt" />);
    const root = $('[data-ui="snippet"]');
    expect(root.attr('data-kind')).toBe('code');
    expect(root.attr('data-platform')).toBe('shopify');
    expect(root.find('[data-ui="code-block"]')).toHaveLength(1);
    expect(root.find('h4').text()).toBe('Before you use this');
    expect(root.find('[data-part="caveats"] li')).toHaveLength(
      snippet.caveats.length,
    );
  });

  it('puts the caveat heading at the level it is given', () => {
    const snippet = makeFixView().snippet!;
    const $ = renderHtml(
      <SnippetBlock snippet={snippet} label="robots.txt" caveatLevel={5} />,
    );
    expect($('[data-part="caveats"] h5').text()).toBe('Before you use this');
    expect($('h4')).toHaveLength(0);
  });

  it('shows instructions as numbered steps with code parts, and a block for each block', () => {
    const $ = renderHtml(
      <SnippetBlock snippet={INSTRUCTIONS} label="Webflow steps" />,
    );
    const root = $('[data-ui="snippet"]');
    expect(root.attr('data-kind')).toBe('instructions');
    expect(root.attr('data-platform')).toBe('webflow');
    const steps = root.find('ol > li');
    expect(steps).toHaveLength(3);
    expect(steps.first().find('code').text()).toBe('Site settings');
    expect(steps.first().text()).toBe('Open Site settings, then SEO.');
    expect(root.find('[data-ui="code-block"]')).toHaveLength(2);
    expect(root.find('h4')).toHaveLength(0);
  });
});

describe('SourceList', () => {
  it('links every source and marks a search-level one with a dagger and one footnote', () => {
    const sources = [
      sourceView('shopify-robots'),
      sourceView('ahrefs-schema-study'),
      sourceView('ahrefs-llms-study'),
    ];
    const $ = renderHtml(<SourceList sources={sources} />);
    const links = $('[data-ui="sources"] a');
    expect(links).toHaveLength(3);
    links.each((index, link) => {
      expect($(link).attr('href')).toBe(sources[index].url);
      expect($(link).attr('rel')).toBe('noopener');
    });
    const items = $('[data-ui="sources"] li');
    expect(items.eq(0).text()).not.toContain('†');
    expect(items.eq(1).text()).toContain('†');
    expect($.text().split(FOOTNOTE)).toHaveLength(2);
  });

  it('has no footnote when every source is documentation', () => {
    const $ = renderHtml(
      <SourceList sources={[sourceView('shopify-robots')]} />,
    );
    expect($.text()).not.toContain('†');
  });

  it('renders nothing for no sources', () => {
    expect(SourceList({ sources: [] })).toBeNull();
  });

  it('labels the list, unless a heading already names it', () => {
    const sources = [sourceView('shopify-robots')];
    const labelled = renderHtml(<SourceList sources={sources} />);
    expect(labelled('[data-ui="sources"] > p').first().text()).toBe('Sources');
    const bare = renderHtml(<SourceList sources={sources} label={false} />);
    expect(bare('[data-ui="sources"] > p')).toHaveLength(0);
    expect(bare('[data-ui="sources"] a')).toHaveLength(1);
  });
});

describe('Cite', () => {
  it('links each source by its publisher, with a full accessible name', () => {
    const ids: SourceId[] = ['rfc9309', 'ahrefs-schema-study'];
    const $ = renderHtml(<Cite ids={ids} />);
    const links = $('[data-ui="cite"] a');
    expect(links).toHaveLength(2);
    links.each((index, link) => {
      const source = SOURCES[ids[index]];
      expect($(link).attr('href')).toBe(source.url);
      expect($(link).text()).toBe(source.publisher);
      expect($(link).attr('aria-label')).toBe(
        `Source: ${source.publisher}, ${source.title}`,
      );
    });
  });
});

describe('UrlForm', () => {
  it('is a GET form to /report with a labelled text field and one submit button', () => {
    const $ = renderHtml(<UrlForm hidden={{ platform: 'wordpress' }} />);
    const form = $('form[data-ui="url-form"][method="get"][action="/report"]');
    expect(form).toHaveLength(1);
    const input = form.find(
      'input[name="url"][type="text"][inputmode="url"][required]',
    );
    expect(input).toHaveLength(1);
    const id = input.attr('id');
    expect(id).toBeTruthy();
    expect(form.find(`label[for="${id}"]`).text()).not.toBe('');
    const hidden = form.find('input[type="hidden"]');
    expect(hidden).toHaveLength(1);
    expect(hidden.attr('name')).toBe('platform');
    expect(hidden.attr('value')).toBe('wordpress');
    expect(form.find('button[type="submit"]')).toHaveLength(1);
    expect(form.find('button')).toHaveLength(1);
  });

  it('takes a label, a submit label and a value', () => {
    const $ = renderHtml(
      <UrlForm
        label="Store address"
        submitLabel="Scan again"
        defaultValue="shop.example"
      />,
    );
    expect($('label').text()).toBe('Store address');
    expect($('button').text()).toBe('Scan again');
    expect($('input[name="url"]').attr('value')).toBe('shop.example');
    expect($('input[type="hidden"]')).toHaveLength(0);
  });
});

describe('ButtonLink and SubmitButton', () => {
  it('render a link with its href, and noopener for an absolute https link', () => {
    const inner = renderHtml(<ButtonLink href="/methodology">Read</ButtonLink>);
    expect(inner('a[data-ui="button"]').attr('href')).toBe('/methodology');
    expect(inner('a').attr('rel')).toBeUndefined();
    expect(inner('a').attr('data-variant')).toBe('primary');
    const outer = renderHtml(
      <ButtonLink href="https://hire.example/" variant="secondary">
        Hire
      </ButtonLink>,
    );
    expect(outer('a').attr('rel')).toBe('noopener');
    expect(outer('a').attr('data-variant')).toBe('secondary');
  });

  it('render a submit button', () => {
    const $ = renderHtml(<SubmitButton variant="secondary">Go</SubmitButton>);
    expect($('button[type="submit"][data-ui="button"]').text()).toBe('Go');
    expect($('button').attr('data-variant')).toBe('secondary');
  });
});

describe('Notice and FactChip', () => {
  it.each(['info', 'warn'] as const)('shows a %s notice', (tone) => {
    const $ = renderHtml(<Notice tone={tone}>Read this.</Notice>);
    expect($('[data-ui="notice"]').attr('data-tone')).toBe(tone);
    expect($.text()).toContain('Read this.');
  });

  it.each(FACT_STATES)('shows a %s fact with its words', (state) => {
    const $ = renderHtml(
      <FactChip label="Price" state={state} stateLabel="the words" />,
    );
    const chip = $('[data-ui="chip"]');
    expect(chip.attr('data-state')).toBe(state);
    expect(chip.text()).toContain('Price');
    expect(chip.text()).toContain('the words');
    expect(chip.find('[aria-hidden="true"]')).toHaveLength(1);
  });
});

describe('PageShell', () => {
  it('is the main landmark with the one h1 and the lede', () => {
    const $ = renderHtml(
      <PageShell title="Methodology" lede="How it works." width="text">
        <p>Body</p>
      </PageShell>,
    );
    const main = $('main#main');
    expect(main).toHaveLength(1);
    expect(main.attr('data-width')).toBe('text');
    expect(main.find('h1')).toHaveLength(1);
    expect(main.find('h1').text()).toBe('Methodology');
    expect(main.text()).toContain('How it works.');
    expect(main.text()).toContain('Body');
  });
});

describe('every primitive renders hostile text inert', () => {
  const hostileTab: PlatformTab = {
    platform: 'html',
    label: HOSTILE,
    href: '/report?url=x',
    current: true,
    detected: true,
  };
  const cases: [string, ReactElement][] = [
    ['Stamp', <Stamp key="a" level="strong" scope={HOSTILE} />],
    [
      'BotPanel',
      <BotPanel key="a" label={HOSTILE} title={HOSTILE} meta={[HOSTILE]}>
        {HOSTILE}
      </BotPanel>,
    ],
    [
      'CodeBlock',
      <CodeBlock
        key="a"
        code={plain(HOSTILE, 'html')}
        filename={HOSTILE}
        label={HOSTILE}
      />,
    ],
    ['CopyButton', <CopyButton key="a" label={HOSTILE} text={HOSTILE} />],
    ['PrintButton', <PrintButton key="a" label={HOSTILE} />],
    [
      'PlatformTabs',
      <PlatformTabs
        key="a"
        tabs={[hostileTab, { ...hostileTab, current: false, detected: false }]}
        label={HOSTILE}
      />,
    ],
    [
      'Disclosure',
      <Disclosure key="a" summary={HOSTILE}>
        {HOSTILE}
      </Disclosure>,
    ],
    [
      'SnippetBlock',
      <SnippetBlock
        key="a"
        label={HOSTILE}
        snippet={{
          kind: 'instructions',
          platform: 'html',
          steps: [
            [
              { kind: 'text', text: HOSTILE },
              { kind: 'code', text: HOSTILE },
            ],
          ],
          blocks: [plain(HOSTILE, 'txt')],
          caveats: [HOSTILE],
        }}
      />,
    ],
    [
      'SourceList',
      <SourceList
        key="a"
        sources={[
          {
            id: 'rfc9309',
            title: HOSTILE,
            publisher: HOSTILE,
            url: 'https://a.example/',
            searchLevel: true,
          },
        ]}
      />,
    ],
    [
      'UrlForm',
      <UrlForm
        key="a"
        label={HOSTILE}
        submitLabel={HOSTILE}
        defaultValue={HOSTILE}
        hidden={{ platform: HOSTILE }}
      />,
    ],
    [
      'ButtonLink',
      <ButtonLink key="a" href="/methodology">
        {HOSTILE}
      </ButtonLink>,
    ],
    ['SubmitButton', <SubmitButton key="a">{HOSTILE}</SubmitButton>],
    ['Notice', <Notice key="a">{HOSTILE}</Notice>],
    [
      'FactChip',
      <FactChip key="a" label={HOSTILE} state="missing" stateLabel={HOSTILE} />,
    ],
    [
      'PageShell',
      <PageShell key="a" title={HOSTILE} lede={HOSTILE}>
        {HOSTILE}
      </PageShell>,
    ],
  ];

  it.each(cases)('%s', (_name, element) => {
    const $ = renderHtml(element);
    expect(inertProblems($)).toEqual([]);
    // The hostile string is text, an input's value or an accessible name: never markup.
    const shown = [
      $.text(),
      ...$('input')
        .map((_, input) => $(input).attr('value'))
        .get(),
      ...$('[aria-label]')
        .map((_, node) => $(node).attr('aria-label'))
        .get(),
    ];
    expect(shown.some((text) => text.includes(HOSTILE))).toBe(true);
    expect($('script')).toHaveLength(0);
  });
});

describe('SiteHeader and SiteFooter', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('header: the wordmark links home and the nav is labelled', () => {
    const $ = renderHtml(<SiteHeader />);
    const header = $('header[data-ui="site-header"]');
    expect(header.find('a[data-ui="wordmark"]').attr('href')).toBe('/');
    expect(header.find('a[data-ui="wordmark"]').text()).toBe('Botside');
    const nav = header.find('nav[aria-label="Site"]');
    expect(
      nav
        .find('a')
        .map((_, a) => $(a).attr('href'))
        .get(),
    ).toEqual(['/methodology', '/tools', '/about']);
  });

  it('footer: names the author, links the hire page, and has no source link without a repository', () => {
    vi.stubEnv('BOTSIDE_REPO_URL', undefined);
    const $ = renderHtml(<SiteFooter />);
    const footer = $('footer[data-ui="site-footer"]');
    expect(footer.text()).toContain(`Built by ${AUTHOR.name}.`);
    const hire = footer
      .find('a')
      .filter((_, a) => $(a).text() === 'Hire the author');
    expect(hire.attr('href')).toBe(AUTHOR.hireUrl);
    expect(
      footer.find('a').filter((_, a) => $(a).text() === 'Source code'),
    ).toHaveLength(0);
    expect(footer.find('nav[aria-label="Footer"] a')).toHaveLength(6);
    expect(footer.text()).toContain(
      'Open source under the MIT licence. No accounts, no cookies, no analytics.',
    );
  });

  it('footer: links the source code when the repository is set', () => {
    vi.stubEnv('BOTSIDE_REPO_URL', 'https://code.example/botside');
    const $ = renderHtml(<SiteFooter />);
    const source = $('a').filter((_, a) => $(a).text() === 'Source code');
    expect(source.attr('href')).toBe('https://code.example/botside');
  });
});
