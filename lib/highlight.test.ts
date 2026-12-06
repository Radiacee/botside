import { load } from 'cheerio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SnippetLang } from '@/lib/report/view-types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { highlight } from './highlight';

const LANGS: readonly SnippetLang[] = [
  'liquid',
  'php',
  'json',
  'html',
  'tsx',
  'txt',
  'md',
];
const ELEMENTS = new Set(['pre', 'code', 'span']);
const ATTRIBUTES = new Set(['class', 'style', 'tabindex']);
const STYLE_PROPERTIES = new Set([
  'color',
  'background-color',
  'font-style',
  'font-weight',
  'text-decoration',
]);

/** What in highlighted HTML is not plain, inert markup: one line per problem. */
function markupProblems(html: string): string[] {
  const $ = load(html, null, false);
  const problems: string[] = [];
  for (const node of $('*').toArray()) {
    if (!('attribs' in node && 'tagName' in node)) continue;
    if (!ELEMENTS.has(node.tagName)) {
      problems.push(`a <${node.tagName}> element`);
    }
    for (const [name, value] of Object.entries(node.attribs)) {
      if (!ATTRIBUTES.has(name)) problems.push(`the attribute ${name}`);
      if (name === 'style') problems.push(...styleProblems(value));
    }
  }
  return problems;
}

function styleProblems(style: string): string[] {
  if (/[<>"]|url\(/i.test(style)) return [`the style "${style}"`];
  return style
    .split(';')
    .filter((declaration) => declaration.trim() !== '')
    .flatMap((declaration) => {
      const property = declaration.split(':', 1)[0].trim().toLowerCase();
      return STYLE_PROPERTIES.has(property)
        ? []
        : [`the style property ${property}`];
    });
}

describe('highlight', () => {
  it('turns Liquid into one Shiki pre coloured by CSS variables', async () => {
    const code = '{{ product.title | json }}\n';
    const html = await highlight(code, 'liquid');
    expect(html.startsWith('<pre class="shiki botside"')).toBe(true);
    expect(html).toContain('var(--shiki-token-');
    expect(load(html, null, false).text()).toBe(code);
    expect(markupProblems(html)).toEqual([]);
  });

  it.each(LANGS)(
    'keeps hostile code as text in %s (Review Focus 3)',
    async (lang) => {
      const html = await highlight(HOSTILE, lang);
      const $ = load(html, null, false);
      expect($('script')).toHaveLength(0);
      expect(markupProblems(html)).toEqual([]);
      expect($.text()).toBe(HOSTILE);
    },
  );

  it('highlights a snippet of the largest size in under 2 seconds', async () => {
    const line =
      '{% for rule in group.rules %}{{ rule | escape }}{% endfor %}\n';
    const code = line.repeat(Math.ceil(8000 / line.length)).slice(0, 8000);
    await highlight('{{ warm }}', 'liquid'); // the highlighter is made once, outside the timing
    const started = performance.now();
    const html = await highlight(code, 'liquid');
    expect(performance.now() - started).toBeLessThan(2000);
    expect(load(html, null, false).text()).toBe(code);
  });
});

describe('highlight when Shiki fails', () => {
  afterEach(() => {
    vi.doUnmock('shiki/core');
    vi.resetModules();
  });

  it('returns the code escaped in a plain pre, and never throws', async () => {
    vi.resetModules();
    vi.doMock('shiki/core', async (importOriginal) => ({
      ...(await importOriginal<typeof import('shiki/core')>()),
      createHighlighterCore: () => Promise.reject(new Error('no grammar')),
    }));
    const { highlight: failing } = await import('./highlight');
    const code = `<a href="x">'&'</a>\n`;
    const html = await failing(code, 'html');
    expect(html).toBe(
      '<pre class="shiki botside" tabindex="0"><code>&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;\n</code></pre>',
    );
    expect(load(html, null, false).text()).toBe(code);
    const hostile = await failing(HOSTILE, 'liquid');
    expect(load(hostile, null, false).text()).toBe(HOSTILE);
    expect(markupProblems(hostile)).toEqual([]);
  });

  it('makes the highlighter again after making it failed', async () => {
    vi.resetModules();
    const make = vi.fn();
    vi.doMock('shiki/core', async (importOriginal) => {
      const real = await importOriginal<typeof import('shiki/core')>();
      make
        .mockImplementationOnce(() => Promise.reject(new Error('no grammar')))
        .mockImplementation(real.createHighlighterCore);
      return { ...real, createHighlighterCore: make };
    });
    const { highlight: flaky } = await import('./highlight');
    expect(await flaky('{{ x }}\n', 'liquid')).not.toContain('var(--shiki-');
    expect(await flaky('{{ x }}\n', 'liquid')).toContain('var(--shiki-');
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('keeps the highlighter when one snippet fails to highlight', async () => {
    vi.resetModules();
    const make = vi.fn();
    vi.doMock('shiki/core', async (importOriginal) => {
      const real = await importOriginal<typeof import('shiki/core')>();
      make.mockImplementation(async (options) => {
        const made = await real.createHighlighterCore(options);
        const codeToHtml = made.codeToHtml.bind(made);
        return {
          ...made,
          codeToHtml: (
            code: string,
            rest: Parameters<typeof codeToHtml>[1],
          ) => {
            if (code === 'boom') throw new Error('tokenizer failed');
            return codeToHtml(code, rest);
          },
        };
      });
      return { ...real, createHighlighterCore: make };
    });
    const { highlight: partial } = await import('./highlight');
    expect(await partial('boom', 'txt')).toBe(
      '<pre class="shiki botside" tabindex="0"><code>boom</code></pre>',
    );
    expect(await partial('ok', 'txt')).toContain('var(--shiki-');
    expect(make).toHaveBeenCalledTimes(1);
  });
});
