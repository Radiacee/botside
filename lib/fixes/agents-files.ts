import type { FixContext, FixGenerator, Snippet } from '../types';
import { mdText, placeholder, safeJson, safeOrigin, safeUrl } from './escape';
import { fixMeta } from './meta';

// After the example on Shopify's agents.md.liquid page (D2): only `agents`
// and `request` exist in this template.
const SHOPIFY_CODE = `# Agent instructions for {{ agents.store_name }}

This document describes how AI agents can interact with the online store at {{ agents.store_url }}.

## Commerce protocol (UCP)

- Discovery: \`GET {{ agents.ucp_discovery_url }}\`
- MCP endpoint: \`POST {{ agents.mcp_endpoint_url }}\`

### Supported UCP versions

{% for version in agents.ucp_versions %}
- {{ version }}{% if forloop.first %} (latest){% endif %}
{% endfor %}

## Read-only browsing

- Sitemap: {{ agents.sitemap_url }}

Prices and availability are given in {{ agents.currency }}.
`;

const SHOPIFY: Snippet = {
  kind: 'code',
  lang: 'liquid',
  filename: 'templates/agents.md.liquid',
  code: SHOPIFY_CODE,
  caveats: [
    'Shopify already serves /agents.md for your store and mirrors it at /llms.txt, so you need this template only to write your own text.',
    'Only the agents and request objects exist in this template: shop, product and the other theme objects print nothing here.',
    'Leave contact details such as email addresses and phone numbers out of this file.',
  ],
};

const SEO_PLUGINS: Readonly<
  Record<NonNullable<FixContext['seoPlugin']>, string>
> = {
  yoast: 'Yoast SEO',
  rankmath: 'Rank Math',
};

export const fix: FixGenerator = {
  id: 'agents-files',
  generate: (ctx) => {
    const text = llmsTxt(ctx);
    return {
      ...fixMeta('agents-files'),
      snippets: {
        shopify: SHOPIFY,
        html: {
          kind: 'code',
          lang: 'md',
          filename: 'llms.txt',
          code: text,
          caveats: [
            'Upload it to the root folder of your site, so that it is served at /llms.txt.',
            'Replace every REPLACE_WITH_ value, and add a line for each page that describes the site well.',
          ],
        },
        wordpress: wordpress(ctx),
        webflow: webflow(ctx),
        nextjs: {
          kind: 'code',
          lang: 'tsx',
          filename: 'app/llms.txt/route.ts',
          code: routeHandler(text),
          caveats: [
            'Replace every REPLACE_WITH_ value in the text, and add a line for each page that describes the site well.',
            'Delete public/llms.txt if your app has one, so that only this route serves /llms.txt.',
          ],
        },
      },
    };
  },
};

function llmsTxt(ctx: FixContext): string {
  const name = ctx.siteName === null ? '' : mdText(ctx.siteName);
  const sitemap = safeUrl(ctx.sitemapUrl);
  const lines = [
    `# ${name === '' ? placeholder('site name') : name}`,
    '',
    `> ${placeholder('one sentence about the site')}`,
    '',
    '## Pages',
    '',
    `- [Home](${safeOrigin(ctx)}/)`,
    `- [${placeholder('page name')}](${placeholder('page url')})`,
  ];
  if (sitemap !== null) lines.push(`- [Sitemap](${markdownUrl(sitemap)})`);
  return `${lines.join('\n')}\n`;
}

function routeHandler(text: string): string {
  return `// Serves llms.txt as plain text at /llms.txt.
const body = ${safeJson(text)};

export function GET() {
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
`;
}

function wordpress(ctx: FixContext): Snippet {
  const check = `Open \`${safeOrigin(ctx)}/llms.txt\` in a browser to check that the file is served.`;
  const steps =
    ctx.seoPlugin === null
      ? [
          'Write the file: a title line that starts with `# `, a one-sentence summary of the site and a list of links to its main pages.',
          'Save it as `llms.txt` and upload it to the root folder of your WordPress site, where `wp-config.php` is.',
          check,
        ]
      : [
          `Turn on the llms.txt feature in ${SEO_PLUGINS[ctx.seoPlugin]}, which writes the file for you.`,
          check,
        ];
  return {
    kind: 'instructions',
    lang: 'md',
    code: numbered(steps),
    caveats:
      ctx.seoPlugin === null
        ? [
            'Yoast SEO and Rank Math can generate llms.txt: with one of them installed, turn its llms.txt feature on instead of uploading a file.',
          ]
        : [],
  };
}

function webflow(ctx: FixContext): Snippet {
  return {
    kind: 'instructions',
    lang: 'md',
    code: numbered([
      'Write the file: a title line that starts with `# `, a one-sentence summary of the site and a list of links to its main pages.',
      'Save it as `llms.txt`; it must be under 100 KB.',
      'Upload it in Site settings, under SEO, and publish the site.',
      `Open \`${safeOrigin(ctx)}/llms.txt\` on your own domain to check: Webflow does not serve the file on the staging domain.`,
    ]),
    caveats: [],
  };
}

function numbered(steps: readonly string[]): string {
  return `${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}\n`;
}

// Parentheses end a Markdown link destination early.
function markdownUrl(url: string): string {
  return url.replace(/[()]/g, (char) => (char === '(' ? '%28' : '%29'));
}
