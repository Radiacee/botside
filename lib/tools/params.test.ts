import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { LIMITS } from '@/lib/config';
import { PLACEHOLDER_ORIGIN } from '@/lib/fixes/escape';
import { TRAINING_TOKENS } from '@/lib/fixes/vocabulary';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { isAllowed, parseRobots } from '@/lib/parse/robots';
import type { SnippetView } from '@/lib/report/view-types';
import { HOSTILE, HOSTILE_MARKERS } from '@/test/helpers/fix-context';
import {
  productToolContext,
  readProductTool,
  readRobotsTool,
  robotsToolContext,
  robotsToolSiteRefused,
  toolResult,
  type ToolResult,
} from './params';

// A highlighter that escapes and nothing more: the tests read the snippet's own text.
const plain = async (code: string) => code.replaceAll('<', '&lt;');

// What a page without a scan must never say (fact V22).
const FINDING = /Botside (saw|found|did not detect)|Your current /;

function sentences(snippet: SnippetView | null): string[] {
  if (snippet === null) return [];
  const steps =
    snippet.kind === 'instructions'
      ? snippet.steps.map((step) => step.map((part) => part.text).join(''))
      : [];
  return [...snippet.caveats, ...steps];
}

function codeOf(result: ToolResult): string {
  const { snippet } = result;
  if (snippet?.kind !== 'code') throw new Error('expected a code snippet');
  return snippet.code.code;
}

describe('readRobotsTool', () => {
  it('defaults to plain HTML, no opt-out and no site', () => {
    expect(readRobotsTool({})).toEqual({
      platform: 'html',
      training: 'allow',
      site: '',
    });
  });

  it('falls back to HTML for an unknown platform and keeps a known one', () => {
    expect(readRobotsTool({ platform: 'evil' }).platform).toBe('html');
    expect(readRobotsTool({ platform: 'webflow' }).platform).toBe('webflow');
    expect(readRobotsTool({ platform: ['nextjs', 'html'] }).platform).toBe(
      'nextjs',
    );
  });

  it('keeps training=block and reads anything else as allow', () => {
    expect(readRobotsTool({ training: 'block' }).training).toBe('block');
    for (const value of ['allow', 'BLOCK', 'yes', '', undefined]) {
      expect(readRobotsTool({ training: value }).training).toBe('allow');
    }
  });

  it('trims the site and cuts it at the URL length limit', () => {
    expect(readRobotsTool({ site: '  tidewater.example  ' }).site).toBe(
      'tidewater.example',
    );
    const long = `${'a'.repeat(3_000)}.example`;
    const site = readRobotsTool({ site: ` ${long}` }).site;
    expect(site).toHaveLength(LIMITS.maxUrlLength);
    expect(LIMITS.maxUrlLength).toBe(2_048);
    expect(site).toBe(long.slice(0, 2_048));
  });
});

describe('robotsToolContext', () => {
  it('takes origin, host and sitemap from a site the URL policy accepts', () => {
    const ctx = robotsToolContext({
      platform: 'html',
      training: 'allow',
      site: 'tidewater.example',
    });
    expect(ctx.origin).toBe('https://tidewater.example');
    expect(ctx.host).toBe('tidewater.example');
    expect(ctx.sitemapUrl).toBe('https://tidewater.example/sitemap.xml');
  });

  it('keeps the placeholder for a refused or empty site', () => {
    for (const site of [HOSTILE, 'http://127.0.0.1', '']) {
      const ctx = robotsToolContext({
        platform: 'html',
        training: 'allow',
        site,
      });
      expect(ctx.origin, site).toBe(PLACEHOLDER_ORIGIN);
      expect(ctx.host, site).toBe('your-site.example');
      expect(ctx.sitemapUrl, site).toBeNull();
    }
  });

  // The URL policy accepts these hosts, but no generator writes them (rule S2): the context
  // keeps the placeholder, so the page can say that the address was not used.
  for (const site of ['a{{x}}.example', "tide'water.example"]) {
    it(`keeps the placeholder and writes no Sitemap line for ${site}`, async () => {
      for (const platform of ['html', 'nextjs'] as const) {
        const ctx = robotsToolContext({ platform, training: 'allow', site });
        expect(ctx.origin, platform).toBe(PLACEHOLDER_ORIGIN);
        expect(ctx.sitemapUrl, platform).toBeNull();
        const code = codeOf(await toolResult('robots-ai-rules', ctx, plain));
        expect(code, platform).not.toMatch(/sitemap/i);
        expect(code, platform).not.toContain(site);
      }
      const webflow = await toolResult(
        'robots-ai-rules',
        robotsToolContext({ platform: 'webflow', training: 'allow', site }),
        plain,
      );
      const text = JSON.stringify(webflow.snippet);
      expect(text).toContain(`${PLACEHOLDER_ORIGIN}/robots.txt`);
      expect(text).not.toContain(site);
      expect(
        robotsToolSiteRefused({ platform: 'html', training: 'allow', site }),
      ).toBe(true);
    });
  }

  it('says whether a typed site was refused', () => {
    const refused = (site: string) =>
      robotsToolSiteRefused({ platform: 'html', training: 'allow', site });
    expect(refused('')).toBe(false);
    expect(refused('tidewater.example')).toBe(false);
    expect(refused('your-site.example')).toBe(false);
    expect(refused(HOSTILE)).toBe(true);
    expect(refused('http://127.0.0.1')).toBe(true);
  });

  it('holds nothing of a hostile site', () => {
    const json = JSON.stringify(
      robotsToolContext({
        platform: 'webflow',
        training: 'block',
        site: HOSTILE,
      }),
    );
    for (const marker of HOSTILE_MARKERS) expect(json).not.toContain(marker);
  });

  it('sets the training opt-out only when asked', () => {
    const base = { platform: 'html', site: '' } as const;
    expect(
      robotsToolContext({ ...base, training: 'block' }).robots.blockedTraining,
    ).toEqual([...TRAINING_TOKENS]);
    expect(
      robotsToolContext({ ...base, training: 'allow' }).robots.blockedTraining,
    ).toEqual([]);
  });

  it('adds no finding to the generic context', () => {
    const ctx = robotsToolContext({
      platform: 'wordpress',
      training: 'block',
      site: 'tidewater.example',
    });
    expect(ctx.seoPlugin).toBeNull();
    expect(ctx.woocommerce).toBe(true);
    expect(ctx.robots.blockedSearch).toEqual([]);
    expect(ctx.robots.blockedUser).toEqual([]);
  });
});

describe('the robots tool result', () => {
  it('opts out of training and keeps AI search and Google in', async () => {
    const result = await toolResult(
      'robots-ai-rules',
      robotsToolContext({ platform: 'html', training: 'block', site: '' }),
      plain,
    );
    expect(result.snippet?.kind).toBe('code');
    const file = parseRobots(codeOf(result));
    expect(isAllowed(file, 'GPTBot', '/').allowed).toBe(false);
    expect(isAllowed(file, 'OAI-SearchBot', '/').allowed).toBe(true);
    expect(isAllowed(file, 'Googlebot', '/').allowed).toBe(true);
  });

  it('lets training crawlers in when left alone', async () => {
    const result = await toolResult(
      'robots-ai-rules',
      robotsToolContext({ platform: 'html', training: 'allow', site: '' }),
      plain,
    );
    const file = parseRobots(codeOf(result));
    expect(isAllowed(file, 'GPTBot', '/').allowed).toBe(true);
    expect(isAllowed(file, 'OAI-SearchBot', '/').allowed).toBe(true);
  });

  it('writes the Sitemap line for an accepted site', async () => {
    const result = await toolResult(
      'robots-ai-rules',
      robotsToolContext({
        platform: 'html',
        training: 'allow',
        site: 'tidewater.example',
      }),
      plain,
    );
    expect(codeOf(result)).toContain(
      'Sitemap: https://tidewater.example/sitemap.xml',
    );
  });

  it('has a version for every platform, with the fix metadata', async () => {
    for (const platform of PLATFORMS) {
      const result = await toolResult(
        'robots-ai-rules',
        robotsToolContext({ platform, training: 'allow', site: '' }),
        plain,
      );
      expect(result.snippet, platform).not.toBeNull();
      expect(result.snippet?.platform).toBe(platform);
      expect(result.title).toBe('Let AI search crawlers through robots.txt');
      expect(result.effort).not.toBe('');
      expect(result.role).not.toBe('');
      expect(result.why).not.toBe('');
    }
  });

  it('highlights with lib/highlight.ts by default', async () => {
    const result = await toolResult(
      'robots-ai-rules',
      robotsToolContext({ platform: 'html', training: 'allow', site: '' }),
    );
    expect(result.snippet?.kind === 'code' && result.snippet.code.html).toMatch(
      /^<pre class="shiki/,
    );
  });
});

describe('the sources behind each tool (U10)', () => {
  it("cites the robots check's sources", async () => {
    const result = await toolResult(
      'robots-ai-rules',
      robotsToolContext({ platform: 'html', training: 'allow', site: '' }),
      plain,
    );
    expect(result.sourceIds).toEqual(
      getCheck('reach.robots-ai').evidence.sourceIds,
    );
    expect(result.sourceIds).toContain('rfc9309');
  });

  it("cites the merchant listing check's sources", async () => {
    const result = await toolResult(
      'product-jsonld',
      productToolContext({ platform: 'shopify' }),
      plain,
    );
    expect(result.sourceIds).toEqual(
      getCheck('google.product-listing').evidence.sourceIds,
    );
    expect(result.sourceIds).toContain('ahrefs-schema-study');
    expect(result.sourceIds).toContain('google-merchant-listing');
  });
});

describe('readProductTool and productToolContext', () => {
  it('defaults to Shopify and falls back to it', () => {
    expect(readProductTool({})).toEqual({ platform: 'shopify' });
    expect(readProductTool({ platform: 'evil' })).toEqual({
      platform: 'shopify',
    });
    expect(readProductTool({ platform: 'wordpress' })).toEqual({
      platform: 'wordpress',
    });
  });

  it('sets no SEO plugin and assumes WooCommerce on WordPress', () => {
    const ctx = productToolContext({ platform: 'wordpress' });
    expect(ctx.seoPlugin).toBeNull();
    expect(ctx.woocommerce).toBe(true);
  });

  it('gives Liquid for Shopify and PHP for WordPress', async () => {
    const shopify = await toolResult(
      'product-jsonld',
      productToolContext({ platform: 'shopify' }),
      plain,
    );
    expect(shopify.snippet?.kind).toBe('code');
    if (shopify.snippet?.kind !== 'code') return;
    expect(shopify.snippet.code.lang).toBe('liquid');
    expect(shopify.snippet.filename).toBe(
      'snippets/botside-product-jsonld.liquid',
    );
    expect(shopify.platformName).toBe('Shopify');

    const wordpress = await toolResult(
      'product-jsonld',
      productToolContext({ platform: 'wordpress' }),
      plain,
    );
    expect(
      wordpress.snippet?.kind === 'code' && wordpress.snippet.code.lang,
    ).toBe('php');
    expect(wordpress.platformName).toBe('WordPress');
  });
});

describe('no finding without a scan (fact V22)', () => {
  const contexts = (platform: Platform) => [
    {
      fix: 'robots-ai-rules' as const,
      ctx: robotsToolContext({ platform, training: 'allow', site: '' }),
    },
    {
      fix: 'robots-ai-rules' as const,
      ctx: robotsToolContext({
        platform,
        training: 'block',
        site: 'tidewater.example',
      }),
    },
    { fix: 'product-jsonld' as const, ctx: productToolContext({ platform }) },
  ];

  it('no caveat and no step of either tool states a finding', async () => {
    for (const platform of PLATFORMS) {
      for (const { fix, ctx } of contexts(platform)) {
        const result = await toolResult(fix, ctx, plain);
        expect(FINDING.test(result.why), `${fix} why`).toBe(false);
        for (const sentence of sentences(result.snippet)) {
          expect(sentence, `${fix} on ${platform}`).not.toMatch(FINDING);
        }
      }
    }
  });
});
