import { describe, expect, it } from 'vitest';
import { getCheck } from '@/lib/audit/registry';
import { PLACEHOLDER } from '@/lib/fixes/escape';
import { PLATFORMS, type Platform } from '@/lib/ids';
import { extractStructuredData } from '@/lib/parse/jsonld';
import type { FixContext, Snippet } from '@/lib/types';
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
  runPhp,
} from '@/test/helpers/snippet-parsers';
import { fix } from './organization-jsonld';

describeFixContract(fix);

it('matches its snapshots', async () => {
  await expectFixSnapshots(fix, [
    'default',
    'tidewater',
    'northlight',
    'streamed',
    'hostile',
  ]);
});

// The graph every snippet writes.
interface GraphJson {
  '@context': string;
  '@graph': { '@type': string; name: string; url: string; logo?: string }[];
}

const OPEN = '<script type="application/ld+json">';
const CLOSE = '</script>';
const NO_PHP = runPhp('<?php\n', '1') === null;

/** The fix's snippet for `platform` in `ctx`. */
function snippet(
  platform: Platform,
  ctx: FixContext = makeFixContext(),
): Snippet {
  const found = fix.generate(ctx).snippets[platform];
  if (found === undefined) throw new Error(`No ${platform} snippet`);
  return found;
}

/** The body of the one JSON-LD script element that `html` is; it holds no `<`. */
function scriptBody(html: string): string {
  const trimmed = html.trim();
  expect(trimmed.startsWith(OPEN) && trimmed.endsWith(CLOSE), trimmed).toBe(
    true,
  );
  const body = trimmed.slice(OPEN.length, -CLOSE.length);
  expect(body).not.toContain('<');
  return body;
}

describe('the Shopify snippet', () => {
  const { code } = snippet('shopify');
  const LOGO = { src: 'files/logo.png', width: 800, height: 200 };

  function render(pageType: string, logo: unknown): string {
    return renderLiquid(code, {
      request: { page_type: pageType },
      shop: { name: HOSTILE, url: 'https://store.example', brand: { logo } },
    });
  }

  it('names the store in both nodes on the home page, a hostile name included', () => {
    const graph = JSON.parse(scriptBody(render('index', LOGO))) as GraphJson;
    expect(graph).toEqual({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          name: HOSTILE,
          url: 'https://store.example',
          logo: 'https://cdn.shop.example/files/logo.png?width=600',
        },
        { '@type': 'WebSite', name: HOSTILE, url: 'https://store.example' },
      ],
    });
  });

  it('leaves the logo out when the store has none', () => {
    const graph = JSON.parse(scriptBody(render('index', null))) as GraphJson;
    expect(graph['@graph'][0]).not.toHaveProperty('logo');
  });

  it('prints nothing but white space off the home page', () => {
    expect(render('product', LOGO).trim()).toBe('');
  });
});

describe.each(['html', 'webflow'] as const)('the %s snippet', (platform) => {
  function graph(ctx: FixContext): GraphJson {
    return assertHtml(snippet(platform, ctx).code).jsonLd[0] as GraphJson;
  }

  it('asks in its comment to check the name and the web address', () => {
    const comment = /<!--([\s\S]*?)-->/.exec(snippet(platform).code)?.[1];
    expect(comment?.replace(/\s+/g, ' ')).toContain(
      ' Check that the name and web address are those of the business, and replace any value that starts with REPLACE_WITH_. ',
    );
  });

  it("names tidewater's business and home page", () => {
    const business = {
      name: 'Tidewater Coffee Roasters',
      url: 'https://tidewater.example/',
    };
    expect(graph(FIXTURE_CONTEXTS.tidewater)['@graph']).toEqual([
      { '@type': 'Organization', ...business },
      { '@type': 'WebSite', ...business },
    ]);
  });

  it('leaves a name the scan did not find to a placeholder', () => {
    const [organization] = graph(FIXTURE_CONTEXTS.northlight)['@graph'];
    expect(organization.name).toMatch(PLACEHOLDER);
    expect(organization.url).toBe('https://northlight-studio.example/');
  });

  it('keeps a hostile name as data and refuses a hostile host', () => {
    expect(graph(FIXTURE_CONTEXTS.hostile)['@graph'][0]).toMatchObject({
      name: HOSTILE,
      url: 'https://hostile.example/',
    });
    expect(graph(hostileContext())['@graph'][0]).toMatchObject({
      name: HOSTILE,
      url: 'https://your-site.example/',
    });
  });

  it('passes google.organization on a home page that holds it', () => {
    const { code } = snippet(platform, FIXTURE_CONTEXTS.tidewater);
    const html = `<html><head>${code}</head><body><h1>x</h1></body></html>`;
    const s = makeSnapshot({
      pageType: 'home',
      page: { html, structured: extractStructuredData(html) },
    });
    expect(getCheck('google.organization').run(s).status).toBe('pass');
  });
});

describe('the WordPress snippet', () => {
  const { code } = snippet('wordpress');

  // Stand-ins for the four WordPress functions the snippet calls.
  function standIns(name: string, frontPage = true): string {
    const encoded = Buffer.from(name).toString('base64');
    return [
      '',
      `function is_front_page() { return ${frontPage ? 'true' : 'false'}; }`,
      `function get_bloginfo( $show ) { return base64_decode( '${encoded}' ); }`,
      "function home_url( $path ) { return 'https://shop.example' . $path; }",
      'function wp_json_encode( $data, $flags ) { return json_encode( $data, $flags ); }',
      '',
    ].join('\n');
  }

  it('prints in the head', () => {
    expect(assertPhp(code).hooks).toEqual(['wp_head']);
  });

  it.skipIf(NO_PHP)(
    'keeps a blog name that closes the script inside the JSON',
    () => {
      const name = 'Tide & Co </script><script>alert(1)</script>';
      const output =
        runPhp(
          code + standIns(name),
          'botside_organization_structured_data()',
        ) ?? '';
      expect(output.split(CLOSE)).toEqual([expect.any(String), '\n']);
      expect(output.startsWith(OPEN)).toBe(true);
      const graph = JSON.parse(
        output.slice(OPEN.length, -`${CLOSE}\n`.length),
      ) as GraphJson;
      expect(graph['@graph']).toEqual([
        { '@type': 'Organization', name, url: 'https://shop.example/' },
        { '@type': 'WebSite', name, url: 'https://shop.example/' },
      ]);
    },
  );

  it.skipIf(NO_PHP)(
    'decodes the HTML entities WordPress stores in the name',
    () => {
      const output =
        runPhp(
          code + standIns('Tide &amp; Co&#039;s'),
          'botside_organization_structured_data()',
        ) ?? '';
      const graph = JSON.parse(
        output.slice(OPEN.length, -`${CLOSE}\n`.length),
      ) as GraphJson;
      expect(graph['@graph'].map((node) => node.name)).toEqual([
        "Tide & Co's",
        "Tide & Co's",
      ]);
    },
  );

  it.skipIf(NO_PHP)('prints nothing off the front page', () => {
    expect(
      runPhp(
        code + standIns('Tide', false),
        'botside_organization_structured_data()',
      ),
    ).toBe('');
  });
});

describe.each(['html', 'webflow', 'nextjs'] as const)(
  'the comment of the %s snippet',
  (platform) => {
    it('asks to check the name and the web address', () => {
      // Line breaks and comment marks (`<!--`, `-->`, `//`) folded to single spaces.
      const folded = snippet(platform)
        .code.replace(/<!--|-->|\/\//g, ' ')
        .replace(/\s+/g, ' ');
      expect(folded).toContain('name and web address');
    });
  },
);

describe('the Next.js snippet', () => {
  interface ScriptElement {
    props: { type: string; dangerouslySetInnerHTML: { __html: string } };
  }

  // The script element OrganizationJsonLd renders, with its text checked for "<".
  function render(code: string): { type: string; json: GraphJson } {
    const component = evaluateTs(code)
      .OrganizationJsonLd as () => ScriptElement;
    const { props } = component();
    const html = props.dangerouslySetInnerHTML.__html;
    expect(html).not.toContain('<');
    return { type: props.type, json: JSON.parse(html) as GraphJson };
  }

  it('type-checks against the installed Next.js', () => {
    expect(() =>
      assertNextTypes(
        snippet('nextjs').code,
        'components/organization-json-ld.tsx',
      ),
    ).not.toThrow();
  });

  it('renders the graph in a JSON-LD script', () => {
    const business = {
      name: 'Healthy Example',
      url: 'https://healthy.example/',
    };
    expect(render(snippet('nextjs').code)).toEqual({
      type: 'application/ld+json',
      json: {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Organization', ...business },
          { '@type': 'WebSite', ...business },
        ],
      },
    });
  });

  it('keeps a hostile name as data', () => {
    for (const ctx of [FIXTURE_CONTEXTS.hostile, hostileContext()]) {
      const { json } = render(snippet('nextjs', ctx).code);
      expect(json['@graph'].map((node) => node.name)).toEqual([
        HOSTILE,
        HOSTILE,
      ]);
    }
  });
});

describe('the caveats', () => {
  it('end with the same two notes on every platform', () => {
    for (const platform of PLATFORMS) {
      expect(snippet(platform).caveats.slice(-2), platform).toEqual([
        'If your home page already has Organization or LocalBusiness data without a name or web address, perhaps inside its WebSite or WebPage data, complete that instead of adding this block.',
        'If customers visit you at an address, the type LocalBusiness with that address describes you better than Organization.',
      ]);
    }
  });
});
