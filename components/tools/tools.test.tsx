import { describe, expect, it } from 'vitest';
import { platformName } from '@/lib/fixes/vocabulary';
import { PLATFORMS } from '@/lib/ids';
import type { ToolResult } from '@/lib/tools/params';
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
