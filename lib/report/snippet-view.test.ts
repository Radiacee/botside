import { load } from 'cheerio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Snippet } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { snippetView } from './snippet-view';
import type { SnippetLang } from './view-types';

const fake = async (code: string, lang: SnippetLang) =>
  `<pre data-lang="${lang}">${code.length}</pre>`;
const rejecting = () => Promise.reject(new Error('no highlighter'));

const INSTRUCTIONS: Snippet = {
  kind: 'instructions',
  lang: 'md',
  code: [
    '1. Open `robots.txt` in the editor.',
    '2. Paste the lines below.',
    '',
    '```txt',
    'User-agent: *',
    'Allow: /',
    '```',
    '',
  ].join('\n'),
  caveats: ['Check the file after publishing.'],
};

describe('snippetView', () => {
  it("keeps a code snippet's file name and caveats, and highlights its code", async () => {
    const snippet: Snippet = {
      kind: 'code',
      lang: 'liquid',
      filename: 'templates/robots.txt.liquid',
      code: '{{ robots }}\n',
      caveats: ['One caveat.'],
    };

    expect(await snippetView(snippet, 'shopify', fake)).toStrictEqual({
      kind: 'code',
      platform: 'shopify',
      filename: 'templates/robots.txt.liquid',
      code: {
        lang: 'liquid',
        code: '{{ robots }}\n',
        html: '<pre data-lang="liquid">13</pre>',
      },
      caveats: ['One caveat.'],
    });
  });

  it('gives a code snippet without a file name a null file name', async () => {
    const snippet: Snippet = {
      kind: 'code',
      lang: 'html',
      code: '<p>x</p>\n',
      caveats: [],
    };

    const view = await snippetView(snippet, 'html', fake);

    expect(view).toMatchObject({ kind: 'code', filename: null, caveats: [] });
  });

  it('parses an instructions snippet into steps and highlighted blocks', async () => {
    expect(await snippetView(INSTRUCTIONS, 'webflow', fake)).toStrictEqual({
      kind: 'instructions',
      platform: 'webflow',
      steps: [
        [
          { kind: 'text', text: 'Open ' },
          { kind: 'code', text: 'robots.txt' },
          { kind: 'text', text: ' in the editor.' },
        ],
        [{ kind: 'text', text: 'Paste the lines below.' }],
      ],
      blocks: [
        {
          lang: 'txt',
          code: 'User-agent: *\nAllow: /\n',
          html: '<pre data-lang="txt">23</pre>',
        },
      ],
      caveats: ['Check the file after publishing.'],
    });
  });

  it('copies the caveats rather than sharing them with the snippet', async () => {
    const view = await snippetView(INSTRUCTIONS, 'webflow', fake);

    expect(view.caveats).not.toBe(INSTRUCTIONS.caveats);
  });

  it('resolves with the escaped fallback when the highlighter rejects', async () => {
    const snippet: Snippet = {
      kind: 'code',
      lang: 'liquid',
      code: HOSTILE,
      caveats: [],
    };

    const code = await snippetView(snippet, 'shopify', rejecting);
    const blocks = await snippetView(INSTRUCTIONS, 'shopify', rejecting);

    expect(code.kind === 'code' && code.code.html).toBe(
      `<pre class="shiki botside" tabindex="0"><code>&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;{{ 7*7 }}{% raw %}&lt;?php echo 1; ?&gt;&quot;&#39;;--</code></pre>`,
    );
    expect(blocks.kind === 'instructions' && blocks.blocks[0].html).toBe(
      '<pre class="shiki botside" tabindex="0"><code>User-agent: *\nAllow: /\n</code></pre>',
    );
  });

  it('resolves with the escaped fallback when the highlighter throws', async () => {
    const throwing = (): Promise<string> => {
      throw new Error('broken');
    };
    const snippet: Snippet = {
      kind: 'code',
      lang: 'json',
      code: '{"a":"<b>"}\n',
      caveats: [],
    };

    const view = await snippetView(snippet, 'nextjs', throwing);

    const html = view.kind === 'code' ? view.code.html : '';
    expect(load(html, null, false).text()).toBe(snippet.code);
    expect(html.startsWith('<pre class="shiki botside" tabindex="0">')).toBe(
      true,
    );
  });

  it('uses lib/highlight.ts when no highlighter is given', async () => {
    const snippet: Snippet = {
      kind: 'code',
      lang: 'liquid',
      code: '{{ product.title }}\n',
      caveats: [],
    };

    const view = await snippetView(snippet, 'shopify');

    const html = view.kind === 'code' ? view.code.html : '';
    expect(html).toContain('var(--shiki-');
    expect(load(html, null, false).text()).toBe(snippet.code);
  });

  describe('when Shiki fails', () => {
    afterEach(() => {
      vi.doUnmock('shiki/core');
      vi.resetModules();
    });

    it('falls back to exactly what lib/highlight.ts gives', async () => {
      vi.resetModules();
      vi.doMock('shiki/core', async (importOriginal) => ({
        ...(await importOriginal<typeof import('shiki/core')>()),
        createHighlighterCore: () => Promise.reject(new Error('no grammar')),
      }));
      const { highlight: failing } = await import('@/lib/highlight');
      const snippet: Snippet = {
        kind: 'code',
        lang: 'html',
        code: `${HOSTILE}<a href="x">'&'</a>\n`,
        caveats: [],
      };

      const view = await snippetView(snippet, 'html', rejecting);

      expect(view.kind === 'code' && view.code.html).toBe(
        await failing(snippet.code, 'html'),
      );
    });
  });
});
