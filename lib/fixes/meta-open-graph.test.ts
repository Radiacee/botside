import { Engine } from 'php-parser';
import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { parsePage } from '@/lib/parse/html';
import {
  FIXTURE_CONTEXTS,
  HOSTILE,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { renderLiquid } from '@/test/helpers/liquid-render';
import { makeSnapshot } from '@/test/helpers/snapshot';
import {
  assertHtml,
  assertNextTypes,
  assertPhp,
  evaluateTs,
} from '@/test/helpers/snippet-parsers';
import { FIX_META } from './meta';
import { fix } from './meta-open-graph';

const URL_ = 'https://tidewater.example/products/tea';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, [
    'default',
    'northlight',
    'loopcart',
    'hostile',
  ]);
});

function snippet(
  platform: 'shopify' | 'html' | 'wordpress' | 'webflow' | 'nextjs',
  ctx = makeFixContext(),
) {
  const found = fix.generate(ctx).snippets[platform];
  if (found === undefined) throw new Error(`no ${platform} snippet`);
  return found;
}

function page(head: string): string {
  return `<!doctype html><html lang="en"><head>${head}</head><body><main><h1>Tea</h1><p>Loose leaf tea.</p></main></body></html>`;
}

function metadataStatus(html: string): string {
  const facts = parsePage(html, URL_);
  return getCheck('read.metadata-in-head').run(
    makeSnapshot({ page: { html, facts } }),
  ).status;
}

describe('shopify', () => {
  const { code } = snippet('shopify');
  const drops = {
    page_title: 'Tea & "Cups"',
    page_description: 'Bright & "sweet" <b>',
    shop: { name: HOSTILE },
    canonical_url: URL_,
    request: { page_type: 'product' },
    page_image: { src: 'files/tea.jpg' },
  };

  it('puts every item in the head', () => {
    const html = page(renderLiquid(code, drops));
    const facts = parsePage(html, URL_);
    expect(facts.title).toBe('Tea & "Cups"');
    expect(facts.metaDescription).toBe('Bright & "sweet" <b>');
    expect(facts.og['og:title']).toBe('Tea & "Cups"');
    expect(facts.og['og:description']).toBe('Bright & "sweet" <b>');
    expect(facts.og['og:image']).toBe(
      'https://cdn.shop.example/files/tea.jpg?width=1200',
    );
    expect(facts.og['og:site_name']).toBe(HOSTILE);
    expect(facts.og['og:type']).toBe('product');
    expect(facts.metaInBody).toEqual([]);
    expect(metadataStatus(html)).toBe('pass');
  });

  it('leaves out the description and the image when the page has none', () => {
    const rendered = renderLiquid(code, {
      ...drops,
      page_description: '',
      page_image: null,
    });
    expect(rendered).not.toContain('name="description"');
    expect(rendered).not.toContain('og:description');
    expect(rendered).not.toContain('og:image');
    expect(rendered).toContain('og:title');
  });
});

describe('html', () => {
  it('writes only the missing items', () => {
    const { code } = snippet('html', FIXTURE_CONTEXTS.loopcart);
    const facts = assertHtml(code);
    expect(facts.title).toBeNull();
    expect(Object.keys(facts.meta)).toEqual([
      'description',
      'og:title',
      'og:description',
      'og:image',
    ]);
  });

  it('writes all five items and the site name in the generic case', () => {
    const facts = assertHtml(snippet('html').code);
    expect(facts.title).toBe('REPLACE_WITH_PAGE_TITLE');
    expect(facts.meta).toEqual({
      description: 'REPLACE_WITH_ONE_OR_TWO_SENTENCES',
      'og:title': 'REPLACE_WITH_PAGE_TITLE',
      'og:description': 'REPLACE_WITH_ONE_OR_TWO_SENTENCES',
      'og:image': 'REPLACE_WITH_IMAGE_URL',
      'og:type': 'website',
      'og:url': 'REPLACE_WITH_PAGE_URL',
      'og:site_name': 'Healthy Example',
    });
  });

  it('completes a page that already has a title', () => {
    const filled = snippet('html', FIXTURE_CONTEXTS.loopcart)
      .code.replaceAll(
        'REPLACE_WITH_ONE_OR_TWO_SENTENCES',
        'Loop carts for shops.',
      )
      .replaceAll('REPLACE_WITH_PAGE_TITLE', 'Loopcart')
      .replaceAll(
        'REPLACE_WITH_IMAGE_URL',
        'https://loopcart-app.example/share.jpg',
      );
    expect(filled).not.toMatch(/REPLACE_WITH_[A-Z]/);
    const before = page('<title>Loopcart</title>');
    expect(metadataStatus(before)).toBe('warn');
    expect(metadataStatus(page(`<title>Loopcart</title>${filled}`))).toBe(
      'pass',
    );
  });

  it('writes a hostile site name as inert text', () => {
    const { code } = snippet('html', hostileContext());
    expect(assertHtml(code).meta['og:site_name']).toBe(HOSTILE);
  });

  it('asks to move tags that are in the body', () => {
    const ctx = makeFixContext({ metadata: { inBodyOnly: ['og:image'] } });
    expect(snippet('html', ctx).caveats[0]).toBe(
      'Your page already has some of these tags in its body: move them into the head instead of adding a second copy.',
    );
    expect(snippet('html').caveats.join(' ')).not.toContain('body');
  });
});

describe('wordpress', () => {
  const { code } = snippet('wordpress');

  it('hooks into wp_head', () => {
    expect(assertPhp(code).hooks).toEqual(['wp_head']);
  });

  it('escapes every dynamic value it echoes', () => {
    const program = new Engine({ parser: { suppressErrors: false } }).parseCode(
      code,
      'snippet.php',
    );
    const echoes: unknown[] = [];
    visit(program, (node) => {
      if (node.kind === 'echo') echoes.push(...(node.expressions as unknown[]));
    });
    expect(echoes.length).toBeGreaterThan(0);
    for (const expression of echoes) {
      for (const part of concatenated(expression as PhpNode)) {
        const escaped =
          part.kind === 'call' &&
          ['esc_attr', 'esc_url'].includes(
            (part.what as PhpNode).name as string,
          );
        expect(part.kind === 'string' || escaped, part.kind).toBe(true);
      }
    }
  });

  it('is the same for every context', () => {
    for (const ctx of Object.values(FIXTURE_CONTEXTS)) {
      expect(snippet('wordpress', ctx).code).toBe(code);
    }
  });

  it('points to Yoast SEO when the site uses it', () => {
    const { caveats } = snippet('wordpress', FIXTURE_CONTEXTS.fernhill);
    expect(caveats).toContainEqual(
      expect.stringMatching(/Yoast SEO.*description and social image.*instead/),
    );
  });
});

describe('webflow', () => {
  it('names only the missing items', () => {
    const { code } = snippet('webflow', FIXTURE_CONTEXTS.northlight);
    expect(code).toContain('Open Graph image');
    expect(code.toLowerCase()).not.toContain('title');
  });
});

describe('nextjs', () => {
  it('fills the root metadata from the site', () => {
    const { code } = snippet('nextjs', FIXTURE_CONTEXTS.streamed);
    assertNextTypes(code, 'app/layout.tsx');
    const metadata = evaluateTs(code).metadata as Metadata;
    expect(metadata.metadataBase.href).toBe('https://streamed-meta.example/');
    expect(metadata.title.default).toBe('Streamed');
    expect(metadata.title.template).toBe('%s | Streamed');
  });

  it('keeps hostile strings as data', () => {
    const { code } = snippet('nextjs', hostileContext());
    assertNextTypes(code, 'app/layout.tsx');
    const metadata = evaluateTs(code).metadata as Metadata;
    expect(metadata.title.default).toBe(HOSTILE);
    expect(metadata.title.template).toBe(`%s | ${HOSTILE}`);
    expect(metadata.metadataBase.href).toBe('https://your-site.example/');
  });

  it('points to the Next.js setting when metadata is in the body', () => {
    const pointer = expect.stringContaining(
      `"${FIX_META['next-metadata-in-head'].title}"`,
    );
    expect(snippet('nextjs', FIXTURE_CONTEXTS.streamed).caveats).toContainEqual(
      pointer,
    );
    expect(snippet('nextjs').caveats).not.toContainEqual(pointer);
    const elsewhere = makeFixContext({
      metadata: { inBodyOnly: ['og:image'] },
    });
    expect(snippet('nextjs', elsewhere).caveats).not.toContainEqual(pointer);
  });

  it('uses the placeholder for an empty site name', () => {
    for (const siteName of ['', '   ']) {
      const { code } = snippet('nextjs', makeFixContext({ siteName }));
      const metadata = evaluateTs(code).metadata as Metadata;
      expect(metadata.title.default).toBe('REPLACE_WITH_SITE_NAME');
      expect(metadata.title.template).toBe('%s | REPLACE_WITH_SITE_NAME');
      expect(
        assertHtml(snippet('html', makeFixContext({ siteName })).code).meta,
      ).not.toHaveProperty('og:site_name');
    }
  });
});

interface Metadata {
  metadataBase: URL;
  title: { default: string; template: string };
}

interface PhpNode {
  kind: string;
  type?: string;
  left?: PhpNode;
  right?: PhpNode;
  what?: PhpNode;
  name?: unknown;
  [key: string]: unknown;
}

// The operands of a chain of `.` concatenations, left to right.
function concatenated(node: PhpNode): PhpNode[] {
  if (node.kind === 'bin' && node.type === '.') {
    return [...concatenated(node.left!), ...concatenated(node.right!)];
  }
  return [node];
}

function visit(node: unknown, see: (node: PhpNode) => void): void {
  if (Array.isArray(node)) {
    node.forEach((child) => visit(child, see));
  } else if (typeof node === 'object' && node !== null) {
    if (typeof (node as PhpNode).kind === 'string') see(node as PhpNode);
    for (const [key, child] of Object.entries(node)) {
      if (key !== 'loc') visit(child, see);
    }
  }
}
