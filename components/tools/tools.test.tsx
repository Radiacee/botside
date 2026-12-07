import { describe, expect, it } from 'vitest';
import { SOURCES } from '@/lib/data/sources';
import { platformName } from '@/lib/fixes/vocabulary';
import { PLATFORMS } from '@/lib/ids';
import {
  productToolContext,
  robotsToolContext,
  toolResult,
  type ToolResult,
} from '@/lib/tools/params';
import { HOSTILE } from '@/test/helpers/fix-context';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import { makeFixView } from '@/test/helpers/report-view';
import { PlatformField, RadioField, TextField, ToolForm } from './tool-form';
import { ToolOutput } from './tool-output';

function result(overrides: Partial<ToolResult> = {}): ToolResult {
  const fix = makeFixView();
  return {
    title: fix.title,
    why: fix.why,
    effort: fix.effort,
    role: fix.role,
    platformName: 'Shopify',
    snippet: fix.snippet,
    sourceIds: [],
    ...overrides,
  };
}

describe('ToolForm', () => {
  it('is a plain GET form with a legend and a Generate button', () => {
    const $ = renderHtml(
      <ToolForm action="/tools/ai-robots-txt" legend="Your robots.txt">
        <PlatformField value="html" />
      </ToolForm>,
    );
    const form = $('form[method="get"]');
    expect(form).toHaveLength(1);
    expect(form.attr('action')).toBe('/tools/ai-robots-txt');
    expect(form.find('fieldset > legend').first().text()).toBe(
      'Your robots.txt',
    );
    const submit = form.find('button[type="submit"]');
    expect(submit).toHaveLength(1);
    expect(submit.text()).toBe('Generate');
  });
});

describe('PlatformField', () => {
  it('offers five platforms by name, with the given one checked', () => {
    const $ = renderHtml(<PlatformField value="wordpress" />);
    const radios = $('fieldset input[type="radio"][name="platform"]');
    expect(radios).toHaveLength(5);
    expect(radios.toArray().map((radio) => $(radio).attr('value'))).toEqual([
      ...PLATFORMS,
    ]);
    for (const platform of PLATFORMS) {
      const radio = $(`input[value="${platform}"]`);
      const id = radio.attr('id');
      expect(id).toBeTruthy();
      expect($(`label[for="${id}"]`).text()).toBe(platformName(platform));
      expect(radio.is('[checked]'), platform).toBe(platform === 'wordpress');
    }
  });
});

describe('RadioField and TextField', () => {
  it('label every control', () => {
    const $ = renderHtml(
      <>
        <RadioField
          name="training"
          legend="AI training crawlers"
          value="block"
          options={[
            { value: 'allow', label: 'Leave them alone' },
            { value: 'block', label: 'Opt out of AI training' },
          ]}
        />
        <TextField name="site" label="Your site" defaultValue={HOSTILE} />
      </>,
    );
    expect($('legend').text()).toBe('AI training crawlers');
    expect($('input[value="block"]').is('[checked]')).toBe(true);
    expect($('input[value="allow"]').is('[checked]')).toBe(false);
    for (const input of $('input').toArray()) {
      const id = $(input).attr('id');
      expect($(`label[for="${id}"]`)).toHaveLength(1);
    }
    expect($('input[name="site"]').attr('value')).toBe(HOSTILE);
    expect(inertProblems($)).toEqual([]);
  });

  it('shows a note under the text field, tied to it', () => {
    const $ = renderHtml(
      <TextField
        name="site"
        label="Your site"
        defaultValue="x"
        note="Botside cannot use this address."
      />,
    );
    const note = $('[data-part="note"]');
    expect(note.text()).toBe('Botside cannot use this address.');
    expect(note.attr('id')).toBeTruthy();
    expect($('input').attr('aria-describedby')).toBe(note.attr('id'));
  });

  it('has no note when none is given', () => {
    const $ = renderHtml(
      <TextField name="site" label="Your site" defaultValue="" />,
    );
    expect($('[data-part="note"]')).toHaveLength(0);
    expect($('input').attr('aria-describedby')).toBeUndefined();
  });
});

describe('ToolOutput', () => {
  it('shows the title, the why and the snippet', () => {
    const value = result();
    const $ = renderHtml(<ToolOutput result={value} />);
    const section = $('section[data-ui="tool-output"]');
    expect(section).toHaveLength(1);
    expect(section.find('h2').text()).toBe(value.title);
    expect(section.text()).toContain(value.why);
    expect(section.find('[data-ui="snippet"]')).toHaveLength(1);
    expect(section.find('[data-ui="code-block"]')).toHaveLength(1);
  });

  it('cites no source when it has none', () => {
    const $ = renderHtml(<ToolOutput result={result()} />);
    expect($('[data-ui="cite"]')).toHaveLength(0);
  });

  it('cites the sources of the product tool after the why (U10)', async () => {
    const value = await toolResult(
      'product-jsonld',
      productToolContext({ platform: 'shopify' }),
      async (code) => code.replaceAll('<', '&lt;'),
    );
    const $ = renderHtml(<ToolOutput result={value} />);
    const cite = $(
      '[data-ui="tool-output"] [data-part="why"] [data-ui="cite"]',
    );
    expect(cite).toHaveLength(1);
    const hrefs = cite
      .find('a')
      .toArray()
      .map((a) => $(a).attr('href'));
    expect(hrefs).toContain(SOURCES['ahrefs-schema-study'].url);
    expect(hrefs).toContain(SOURCES['google-merchant-listing'].url);
  });

  it('cites the sources of the robots tool after the why (U10)', async () => {
    const value = await toolResult(
      'robots-ai-rules',
      robotsToolContext({ platform: 'html', training: 'allow', site: '' }),
      async (code) => code.replaceAll('<', '&lt;'),
    );
    const $ = renderHtml(<ToolOutput result={value} />);
    const hrefs = $(
      '[data-ui="tool-output"] [data-part="why"] [data-ui="cite"] a',
    )
      .toArray()
      .map((a) => $(a).attr('href'));
    expect(hrefs).toEqual(value.sourceIds.map((id) => SOURCES[id].url));
    expect(hrefs).toContain(SOURCES.rfc9309.url);
  });

  it('says so when the platform has no version', () => {
    const $ = renderHtml(
      <ToolOutput
        result={result({ platformName: 'Webflow', snippet: null })}
      />,
    );
    expect($('[data-ui="snippet"]')).toHaveLength(0);
    expect($('[data-ui="tool-output"]').text()).toContain(
      'There is no Webflow version.',
    );
  });

  it('renders hostile text inert', () => {
    const fix = makeFixView();
    const snippet = fix.snippet;
    if (snippet === null) throw new Error('expected a snippet');
    const $ = renderHtml(
      <>
        <ToolOutput
          result={result({
            title: HOSTILE,
            why: HOSTILE,
            effort: HOSTILE,
            role: HOSTILE,
            platformName: HOSTILE,
            snippet: { ...snippet, caveats: [HOSTILE] },
          })}
        />
        <ToolOutput result={result({ platformName: HOSTILE, snippet: null })} />
        <ToolForm action="/tools/product-json-ld" legend={HOSTILE}>
          <PlatformField value="html" />
        </ToolForm>
      </>,
    );
    expect(inertProblems($)).toEqual([]);
    expect($.text()).toContain(HOSTILE);
  });
});
