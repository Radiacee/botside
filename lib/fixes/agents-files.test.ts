import { describe, expect, it } from 'vitest';
import { textFileFromFetch } from '@/lib/parse/llms';
import {
  FIXTURE_CONTEXTS,
  HOSTILE_MARKERS,
  hostileContext,
  makeFixContext,
} from '@/test/helpers/fix-context';
import {
  CONTRACT_CONTEXTS,
  describeFixContract,
  expectFixSnapshots,
} from '@/test/helpers/fix-contract';
import { renderLiquid } from '@/test/helpers/liquid-render';
import { okFetch } from '@/test/helpers/snapshot';
import {
  assertLiquid,
  assertNextTypes,
  evaluateTs,
} from '@/test/helpers/snippet-parsers';
import { fix } from './agents-files';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, [
    'default',
    'northlight',
    'streamed',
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

const llms = (url: string, body: string) =>
  textFileFromFetch(
    okFetch(url, body, {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    }),
  );

describe('shopify', () => {
  const { code, caveats } = snippet('shopify');
  // Every property of the agents object (spec Appendix A).
  const agents = {
    store_name: 'Lumen Candle Co.',
    store_url: 'https://lumen-candle.example',
    ucp_discovery_url: 'https://lumen-candle.example/.well-known/ucp',
    mcp_endpoint_url: 'https://lumen-candle.example/api/mcp',
    ucp_versions: ['2026-04-08', '2026-01-11'],
    currency: 'EUR',
    sitemap_url: 'https://lumen-candle.example/sitemap.xml',
  };

  it('reads only the agents object', () => {
    const { lookups } = assertLiquid(code);
    for (const lookup of lookups) {
      expect(
        lookup.startsWith('agents.') ||
          lookup === 'version' ||
          lookup === 'forloop.first',
        lookup,
      ).toBe(true);
    }
  });

  it('renders a file with a title and every agents property', () => {
    const text = renderLiquid(code, { agents });
    expect(llms('https://lumen-candle.example/agents.md', text)).toMatchObject({
      state: 'present',
      hasTitle: true,
    });
    for (const value of Object.values(agents).flat()) {
      expect(text).toContain(value);
    }
    expect(text).toContain('- 2026-04-08 (latest)');
    expect(text).not.toContain('2026-01-11 (latest)');
  });

  it('is the same for every context', () => {
    for (const ctx of Object.values(CONTRACT_CONTEXTS)) {
      expect(snippet('shopify', ctx).code).toBe(code);
    }
  });

  it('says what the template is for and what it may hold', () => {
    const text = caveats.join('\n');
    expect(text).toMatch(/already serves \/agents\.md.*\/llms\.txt/);
    expect(text).toMatch(/only the agents and request objects/i);
    expect(text).toMatch(/contact details/i);
  });
});

describe('html', () => {
  it('is an llms.txt with a title and links', () => {
    const { code } = snippet('html');
    const facts = llms('https://healthy.example/llms.txt', code);
    expect(facts).toMatchObject({ state: 'present', hasTitle: true });
    expect(facts.linkCount).toBeGreaterThanOrEqual(1);
    expect(code.split('\n')[0]).toBe('# Healthy Example');
    expect(code).toContain('- [Home](https://healthy.example/)');
    expect(code).toContain('- [Sitemap](https://healthy.example/sitemap.xml)');
  });

  it('uses a placeholder title without a site name', () => {
    const { code } = snippet('html', FIXTURE_CONTEXTS.northlight);
    expect(code.split('\n')[0]).toBe('# REPLACE_WITH_SITE_NAME');
  });

  it('leaves out a sitemap it cannot name', () => {
    const { code } = snippet('html', FIXTURE_CONTEXTS.loopcart);
    expect(code).not.toContain('Sitemap');
  });

  it('keeps hostile strings inert', () => {
    const { code } = snippet('html', hostileContext());
    const title = code.split('\n')[0];
    for (const marker of HOSTILE_MARKERS) {
      expect(title).not.toContain(marker);
    }
    expect(code).toContain('- [Home](https://your-site.example/)');
    expect(llms('https://your-site.example/llms.txt', code).hasTitle).toBe(
      true,
    );
  });
});

describe('nextjs', () => {
  it.each(['default', 'streamed', 'all-hostile'])(
    'serves the llms.txt text for %s',
    async (name) => {
      const ctx = CONTRACT_CONTEXTS[name];
      const { code } = snippet('nextjs', ctx);
      assertNextTypes(code, 'app/llms.txt/route.ts');
      const response = (evaluateTs(code).GET as () => Response)();
      expect(await response.text()).toBe(snippet('html', ctx).code);
      expect(response.headers.get('content-type')).toBe(
        'text/plain; charset=utf-8',
      );
    },
  );
});

describe('wordpress', () => {
  it('names the SEO plugin that can write the file', () => {
    const { code } = snippet('wordpress', FIXTURE_CONTEXTS.fernhill);
    expect(code).toContain('Yoast SEO');
    expect(code).toContain('https://fernhill-botanics.example/llms.txt');
  });

  it('describes an upload without an SEO plugin', () => {
    const { code } = snippet('wordpress');
    expect(code).toMatch(/upload/i);
    expect(code).toContain('root folder');
  });
});

describe('webflow', () => {
  it('gives the upload limits', () => {
    const { code } = snippet('webflow', FIXTURE_CONTEXTS.northlight);
    expect(code).toContain('100 KB');
    expect(code).toContain('staging');
  });
});
