import { fileURLToPath } from 'node:url';
import { chai, describe, expect, it, onTestFinished } from 'vitest';
import {
  fence,
  htmlText,
  jsonLdScript,
  safeOrigin,
  safeUrl,
} from '@/lib/fixes/escape';
import { fixMeta } from '@/lib/fixes/meta';
import { blockedCrawlers } from '@/lib/fixes/vocabulary';
import { FIX_IDS, PLATFORMS, type Platform } from '@/lib/ids';
import type { FixContext, FixGenerator, Snippet } from '@/lib/types';
import {
  FIXTURE_CONTEXTS,
  blankContext,
  hostileContext,
  makeFixContext,
} from './fix-context';
import {
  CONTRACT_CONTEXTS,
  FIX_MATRIX,
  contractProblems,
  describeFixContract,
  expectFixSnapshots,
} from './fix-contract';
import {
  SHOPIFY_LIQUID,
  WORDPRESS_PHP,
  liquidApiProblems,
  phpApiProblems,
} from './platform-apis';
import { assertLiquid, assertPhp } from './snippet-parsers';

// D1: the loop that prints Shopify's default robots.txt rules.
const DEFAULT_LOOP = `{% for group in robots.default_groups %}
  {{- group.user_agent }}

  {%- for rule in group.rules -%}
    {{ rule }}
  {%- endfor -%}

  {%- if group.sitemap != blank -%}
    {{ group.sitemap }}
  {%- endif -%}
{% endfor %}
`;

const NO_USE = { lookups: [], filters: [], tags: [], assigned: [] };

describe('liquidApiProblems', () => {
  it('passes listed Shopify names and reports the others', () => {
    expect(
      liquidApiProblems({ ...NO_USE, lookups: ['product.title'] }),
    ).toEqual([]);
    expect(
      liquidApiProblems({
        ...NO_USE,
        lookups: ['product.tittle'],
        filters: ['money'],
      }),
    ).toEqual([
      'Liquid lookup "product.tittle" is not on the allowlist',
      'Liquid filter "money" is not on the allowlist',
    ]);
    expect(liquidApiProblems({ ...NO_USE, tags: ['render', 'else'] })).toEqual([
      'Liquid tag "render" is not on the allowlist',
    ]);
  });

  it('passes a prefix of a listed path and a name the snippet assigned', () => {
    expect(
      liquidApiProblems({
        ...NO_USE,
        lookups: [
          'product',
          'product.metafields.reviews',
          'rating',
          'rating.rating',
          'version',
        ],
        assigned: ['rating', 'version'],
      }),
    ).toEqual([]);
    expect(
      liquidApiProblems({
        ...NO_USE,
        lookups: ['prod', 'rating.stars'],
        assigned: ['rating'],
      }),
    ).toEqual([
      'Liquid lookup "prod" is not on the allowlist',
      'Liquid lookup "rating.stars" is not on the allowlist',
    ]);
  });

  it("passes D1's default loop", () => {
    expect(liquidApiProblems(assertLiquid(DEFAULT_LOOP))).toEqual([]);
  });
});

describe('phpApiProblems', () => {
  it('passes listed WordPress names and reports the others', () => {
    expect(
      phpApiProblems({ functions: ['get_bloginfo'], methods: [], hooks: [] }),
    ).toEqual([]);
    expect(
      phpApiProblems({ functions: ['get_option'], methods: [], hooks: [] }),
    ).toEqual(['PHP function "get_option" is not on the allowlist']);
    expect(
      phpApiProblems({
        functions: ['is_array'],
        methods: ['get_price'],
        hooks: ['init'],
      }),
    ).toEqual([
      'PHP method "get_price" is not on the allowlist',
      'PHP hook "init" is not on the allowlist',
    ]);
  });

  it('passes a filter on robots_txt', () => {
    expect(
      phpApiProblems(
        assertPhp(
          "<?php\nadd_filter( 'robots_txt', 'botside_robots_txt', 20, 2 );\n\nfunction botside_robots_txt( $output, $public ) {\n    return $output;\n}\n",
        ),
      ),
    ).toEqual([]);
  });
});

describe('SHOPIFY_LIQUID and WORDPRESS_PHP', () => {
  it('give every name a source code', () => {
    const sources = [
      ...Object.values(SHOPIFY_LIQUID.lookups),
      ...Object.values(SHOPIFY_LIQUID.filters),
      ...Object.values(SHOPIFY_LIQUID.tags),
      ...Object.values(WORDPRESS_PHP.hooks),
      ...Object.values(WORDPRESS_PHP.functions),
      ...Object.values(WORDPRESS_PHP.methods),
    ];
    for (const source of sources) expect(source).toMatch(/^(A|P|D[1-5]|N|C)$/);
    expect(Object.keys(SHOPIFY_LIQUID.filters)).toHaveLength(13);
    expect(Object.keys(WORDPRESS_PHP.functions)).toHaveLength(15);
  });
});

const TAB = String.fromCharCode(9);
const CR = String.fromCharCode(13);

const ROBOTS_RULES = `User-agent: *
Allow: /
`;

const ROBOTS_PHP = `<?php
add_filter( 'robots_txt', 'botside_robots_txt', 20, 2 );

function botside_robots_txt( $output, $public ) {
    return $output;
}
`;

const ROBOTS_TS = `import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
  };
}
`;

const SHOPIFY_CAVEAT =
  'Save a copy of your current /robots.txt first, and compare it with the new file after you publish.';

type Snippets = Record<Platform, Snippet>;

function robotsTxt(ctx: FixContext): string {
  const sitemap = safeUrl(ctx.sitemapUrl);
  return sitemap === null
    ? ROBOTS_RULES
    : `${ROBOTS_RULES}
Sitemap: ${sitemap}
`;
}

// A robots-ai-rules generator that keeps every rule, until `change` edits its snippets.
function robotsFix(
  change?: (snippets: Snippets, ctx: FixContext) => void,
): FixGenerator {
  return {
    id: 'robots-ai-rules',
    generate(ctx) {
      const snippets: Snippets = {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'templates/robots.txt.liquid',
          code: DEFAULT_LOOP,
          caveats: [SHOPIFY_CAVEAT],
        },
        wordpress: {
          kind: 'code',
          lang: 'php',
          filename: 'botside-robots.php',
          code: ROBOTS_PHP,
          caveats: [],
        },
        webflow: {
          kind: 'instructions',
          lang: 'md',
          code: `1. Open the robots.txt setting of your site.
2. Replace its rules with these, then publish
   the site.

${fence(robotsTxt(ctx), 'txt')}
`,
          caveats: [],
        },
        nextjs: {
          kind: 'code',
          lang: 'tsx',
          filename: 'app/robots.ts',
          code: ROBOTS_TS,
          caveats: [],
        },
        html: {
          kind: 'code',
          lang: 'txt',
          filename: 'robots.txt',
          code: robotsTxt(ctx),
          caveats: [],
        },
      };
      change?.(snippets, ctx);
      return { ...fixMeta('robots-ai-rules'), snippets };
    },
  };
}

const CORRECT = robotsFix();

// An organization-jsonld generator whose WordPress code prints `url` (PHP) as the
// organization's address.
function organizationFix(url: (ctx: FixContext) => string): FixGenerator {
  return {
    id: 'organization-jsonld',
    generate(ctx) {
      const html = `${jsonLdScript({
        '@context': 'https://schema.org',
        '@type': 'Organization',
        url: safeOrigin(ctx),
      })}
`;
      return {
        ...fixMeta('organization-jsonld'),
        snippets: {
          shopify: {
            kind: 'code',
            lang: 'liquid',
            filename: 'snippets/botside-organization-jsonld.liquid',
            code: `{{ shop.name | json }}
`,
            caveats: [],
          },
          html: { kind: 'code', lang: 'html', code: html, caveats: [] },
          wordpress: {
            kind: 'code',
            lang: 'php',
            filename: 'botside-organization-schema.php',
            code: `<?php
add_action( 'wp_head', 'botside_organization_schema' );

function botside_organization_schema() {
    echo wp_json_encode( array( 'url' => ${url(ctx)} ) );
}
`,
            caveats: [],
          },
          webflow: { kind: 'code', lang: 'html', code: html, caveats: [] },
          nextjs: {
            kind: 'code',
            lang: 'tsx',
            filename: 'components/organization-json-ld.tsx',
            code: `export function OrganizationJsonLd() {
  return null;
}
`,
            caveats: [],
          },
        },
      };
    },
  };
}

const rulesBroken = (fix: FixGenerator) =>
  contractProblems(fix).map((line) => line.slice(0, line.indexOf(':')));

describe('contractProblems', () => {
  it('finds nothing wrong with a generator that keeps every rule', () => {
    expect(contractProblems(CORRECT)).toEqual([]);
  });

  it('gives S1 and inert for a site name in the Liquid, and S1 alone for an escaped one', () => {
    const raw = robotsFix((snippets, ctx) => {
      snippets.shopify.code = `{% comment %}${ctx.siteName ?? ''}{% endcomment %}
${DEFAULT_LOOP}`;
    });
    const escaped = robotsFix((snippets, ctx) => {
      snippets.shopify.code = `{% comment %}${htmlText(ctx.siteName ?? '')}{% endcomment %}
${DEFAULT_LOOP}`;
    });
    const [parses, s1, inert, ...rest] = contractProblems(raw);

    expect(rest).toEqual([]);
    // HOSTILE's raw tag never closes, so the Liquid of both hostile contexts does not parse.
    expect(parses).toBe(
      `parses: hostile/shopify: Liquid: Attempting to end parsing before LiquidRawTag 'comment' was closed on line 1 at "{% comment %}</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1..." (and 1 more)`,
    );
    expect(s1).toBe(
      'S1: default/shopify: the Liquid code differs between the hostile and the blank context at line 1: "{% comment %}</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1..." and "{% comment %}{% endcomment %}" (and 12 more)',
    );
    expect(inert).toBe(
      'inert: default/shopify: the code contains "<script>alert" (and 12 more)',
    );
    expect(rulesBroken(escaped)).toEqual(['S1']);
  });

  it.each<[string, (snippets: Snippets, sitemap: string) => void, string]>([
    [
      'Liquid',
      (snippets, sitemap) => {
        snippets.shopify.code = `${DEFAULT_LOOP}Sitemap: ${sitemap}
`;
      },
      'S1: default/shopify: the Liquid code differs between the hostile and the plain context at line 12: "" and "Sitemap: https://other-shop.example/sitemap.xml" (and 12 more)',
    ],
    [
      'PHP',
      (snippets, sitemap) => {
        snippets.wordpress.code = ROBOTS_PHP.replace(
          'return $output;',
          `return $output . 'Sitemap: ${sitemap}';`,
        );
      },
      `S1: default/wordpress: the PHP code differs between the hostile and the plain context at line 5: "    return $output;" and "    return $output . 'Sitemap: https://other-shop.example/sitemap.xml';" (and 12 more)`,
    ],
  ])(
    'gives S1 for %s that prints the sitemap URL safeUrl keeps',
    (_, write, line) => {
      const fix = robotsFix((snippets, ctx) => {
        const sitemap = safeUrl(ctx.sitemapUrl);
        if (sitemap !== null) write(snippets, sitemap);
      });

      expect(contractProblems(fix)).toEqual([line]);
    },
  );

  it('gives S1 for PHP that prints the origin safeOrigin keeps instead of calling home_url()', () => {
    expect(contractProblems(organizationFix(() => 'home_url()'))).toEqual([]);
    expect(
      rulesBroken(organizationFix((ctx) => `'${safeOrigin(ctx)}'`)),
    ).toEqual(['S1']);
  });

  it('gives inert for a raw sitemap URL written only while crawlers are blocked', () => {
    // Of the 13 contexts, lumen and closed block crawlers, and the hostile
    // versions of their contexts keep those crawlers' tokens.
    const fix = robotsFix((snippets, ctx) => {
      if (blockedCrawlers(ctx).length > 0 && ctx.sitemapUrl !== null) {
        snippets.html.code = `${ROBOTS_RULES}
Sitemap: ${ctx.sitemapUrl}
`;
      }
    });

    expect(contractProblems(fix)).toEqual([
      'inert: lumen/html: the code contains "<script>alert" (and 1 more)',
    ]);
  });

  it('lets Liquid depend on which crawler tokens the context names (S1)', () => {
    const fix = robotsFix((snippets, ctx) => {
      snippets.shopify.code = `{% comment %}Blocked: ${blockedCrawlers(ctx).join(', ')}{% endcomment %}
${DEFAULT_LOOP}`;
    });

    expect(contractProblems(fix)).toEqual([]);
  });

  it('gives inert for a host name in a caveat', () => {
    const fix = robotsFix((snippets, ctx) => {
      snippets.html.caveats = [`This file is for ${ctx.host}.`];
    });

    expect(rulesBroken(fix)).toEqual(['inert']);
  });

  it('gives matrix for a platform outside the row, a missing platform or a wrong file name', () => {
    const extra = robotsFix((snippets) => {
      Object.assign(snippets, { squarespace: snippets.html });
    });
    const missing = robotsFix((snippets) => {
      delete (snippets as Partial<Snippets>).webflow;
    });
    const misnamed = robotsFix((snippets) => {
      snippets.nextjs.filename = 'app/robots.txt';
    });

    expect(contractProblems(extra)).toEqual([
      'matrix: default/squarespace: a snippet, though the matrix has none (and 12 more)',
    ]);
    expect(contractProblems(missing)).toEqual([
      'matrix: default/webflow: no snippet, though the matrix has one (and 12 more)',
    ]);
    expect(contractProblems(misnamed)).toEqual([
      'matrix: default/nextjs: the file name "app/robots.txt" instead of "app/robots.ts" (and 12 more)',
    ]);
  });

  it('gives parses for Liquid that does not parse', () => {
    const fix = robotsFix((snippets) => {
      snippets.shopify.code = `{{ product.title | }}
`;
    });

    expect(contractProblems(fix)).toEqual([
      'parses: default/shopify: Liquid: output whose markup does not parse at "{{ product.title | }}" (and 12 more)',
    ]);
  });

  it('gives S6 for a filter that is not on the allowlist', () => {
    const fix = robotsFix((snippets) => {
      snippets.shopify.code = `${DEFAULT_LOOP}{{ 1 | money }}
`;
    });

    expect(contractProblems(fix)).toEqual([
      'S6: default/shopify: Liquid filter "money" is not on the allowlist (and 12 more)',
    ]);
  });

  it('gives metadata for another title', () => {
    const fix: FixGenerator = {
      id: 'robots-ai-rules',
      generate: (ctx) => ({
        ...CORRECT.generate(ctx),
        title: 'Allow AI crawlers',
      }),
    };

    expect(contractProblems(fix)).toEqual([
      'metadata: default: title is "Allow AI crawlers" instead of "Let AI search crawlers through robots.txt" (and 12 more)',
    ]);
  });

  it('gives pure for a generator that changes its context, varies, or does not survive JSON', () => {
    const pushes: FixGenerator = {
      id: 'robots-ai-rules',
      generate(ctx) {
        ctx.robots.blockedSearch.push('PerplexityBot');
        return CORRECT.generate(ctx);
      },
    };
    let calls = 0;
    const varies = robotsFix((snippets) => {
      calls += 1;
      snippets.html.caveats = [`This is call ${calls}.`];
    });
    const undefinedValue = robotsFix((snippets) => {
      Object.assign(snippets.html, { note: undefined });
    });

    expect(contractProblems(pushes)).toEqual([
      'pure: default: generate changed its context (and 25 more)',
    ]);
    expect(contractProblems(varies)).toEqual([
      'pure: default: two calls with the same context gave different fixes (and 12 more)',
    ]);
    expect(contractProblems(undefinedValue)).toEqual([
      'pure: default: the fix changes in a JSON round trip (and 12 more)',
    ]);
  });

  it('reports a generator that throws under pure, and checks nothing else', () => {
    const fix: FixGenerator = {
      id: 'robots-ai-rules',
      generate() {
        throw new Error('boom');
      },
    };
    expect(contractProblems(fix)).toEqual([
      'pure: default: generate threw: boom (and 12 more)',
    ]);
  });

  it.each<[string, (snippets: Snippets) => void]>([
    [
      `hygiene: default/nextjs: a tab at ${JSON.stringify(`${TAB}return {`)}`,
      (snippets) => {
        snippets.nextjs.code = ROBOTS_TS.replace('  return', `${TAB}return`);
      },
    ],
    [
      'hygiene: default/html: code that does not end with exactly one newline',
      (snippets) => {
        snippets.html.code = snippets.html.code.trimEnd();
      },
    ],
    [
      'hygiene: default/nextjs: code that does not end with exactly one newline',
      (snippets) => {
        snippets.nextjs.code = `${ROBOTS_TS}
`;
      },
    ],
    [
      `hygiene: default/nextjs: a carriage return at ${JSON.stringify(`import type { MetadataRoute } from 'next';${CR}`)}`,
      (snippets) => {
        snippets.nextjs.code = ROBOTS_TS.replace("'next';", `'next';${CR}`);
      },
    ],
    [
      `hygiene: default/nextjs: a trailing space at "import type { MetadataRoute } from 'next'; "`,
      (snippets) => {
        snippets.nextjs.code = ROBOTS_TS.replace("'next';", "'next'; ");
      },
    ],
    [
      'hygiene: default/nextjs: an indentation that is not a multiple of 2 at "   return {"',
      (snippets) => {
        snippets.nextjs.code = ROBOTS_TS.replace('  return', '   return');
      },
    ],
    [
      'hygiene: default/wordpress: an indentation that is not a multiple of 4 at "  return $output;"',
      (snippets) => {
        snippets.wordpress.code = ROBOTS_PHP.replace('    return', '  return');
      },
    ],
    [
      `hygiene: default/webflow: an indentation that is not a multiple of 2 at "   allow: '/',"`,
      (snippets) => {
        snippets.webflow.code = `1. Open the file.
2. Add these lines to it.

${fence(
  `const rules = {
   allow: '/',
};
`,
  'tsx',
)}
`;
      },
    ],
    [
      'hygiene: default/nextjs: 8076 characters of code instead of at most 8,000',
      (snippets) => {
        snippets.nextjs.code = `${ROBOTS_TS}// ${'x'.repeat(7_910)}
`;
      },
    ],
    [
      'hygiene: default/html: 6 caveats instead of at most 5',
      (snippets) => {
        snippets.html.caveats = ['A.', 'B.', 'C.', 'D.', 'E.', 'F.'];
      },
    ],
    [
      'hygiene: default/html: caveat 1 has 314 characters instead of at most 300',
      (snippets) => {
        snippets.html.caveats = [`A ${'very '.repeat(60)}long caveat.`];
      },
    ],
    [
      'hygiene: default/html: caveat 1 has 3 sentences instead of one or two',
      (snippets) => {
        snippets.html.caveats = ['Save a copy. Publish it. Compare the two.'];
      },
    ],
    [
      'hygiene: default/html: caveat 1 does not end with "."',
      (snippets) => {
        snippets.html.caveats = ['Save a copy first'];
      },
    ],
    [
      'hygiene: default/html: caveat 1 does not start with a capital letter or a digit',
      (snippets) => {
        snippets.html.caveats = ['save a copy first.'];
      },
    ],
    [
      'hygiene: default/html: caveat 2 spans more than one line',
      (snippets) => {
        snippets.html.caveats = [
          'Save a copy first.',
          `Save a copy.
Compare it.`,
        ];
      },
    ],
  ])('gives %s', (line, change) => {
    const [found, ...rest] = contractProblems(robotsFix(change));

    expect(rest).toEqual([]);
    expect(found).toContain(line);
  });

  it('leaves the indentation of Markdown outside its fences alone', () => {
    // The webflow instructions continue step 2 three spaces in.
    expect(CORRECT.generate(makeFixContext()).snippets.webflow?.code).toMatch(
      /^ {3}the site[.]$/m,
    );
    expect(rulesBroken(CORRECT)).not.toContain('hygiene');
  });

  it('gives S8 for a banned word in a caveat or in instructions', () => {
    const caveat = robotsFix((snippets) => {
      snippets.html.caveats = ['This may Boost how often crawlers visit.'];
    });
    const instructions = robotsFix((snippets) => {
      snippets.webflow.code = snippets.webflow.code.replace(
        'then publish',
        'then unlock',
      );
    });

    expect(contractProblems(caveat)).toEqual([
      'S8: default/html: the word "boost" in caveat 1 (and 12 more)',
    ]);
    expect(contractProblems(instructions)).toEqual([
      'S8: default/webflow: the word "unlock" in the instructions (and 12 more)',
    ]);
  });
});

describe('FIX_MATRIX', () => {
  it("holds the plan's fix matrix", () => {
    const cells = FIX_IDS.flatMap((id) =>
      PLATFORMS.map((platform) => FIX_MATRIX[id][platform]),
    );
    const filled = cells.filter((cell) => cell !== null);

    expect(filled).toHaveLength(66);
    expect(filled.filter((cell) => cell.kind === 'code')).toHaveLength(24);
    expect(filled.filter((cell) => cell.kind === 'instructions')).toEqual(
      Array(42).fill({ kind: 'instructions', lang: 'md' }),
    );
    expect(
      FIX_IDS.filter((id) => FIX_MATRIX[id].shopify?.kind === 'code'),
    ).toHaveLength(7);
    expect(
      FIX_IDS.filter((id) => FIX_MATRIX[id].html?.kind === 'code'),
    ).toHaveLength(5);
    expect(FIX_MATRIX['next-metadata-in-head']).toEqual({
      shopify: null,
      html: null,
      wordpress: null,
      webflow: null,
      nextjs: { kind: 'code', lang: 'tsx', filename: 'next.config.ts' },
    });
    expect(FIX_MATRIX['robots-ai-rules']).toEqual({
      shopify: {
        kind: 'code',
        lang: 'liquid',
        filename: 'templates/robots.txt.liquid',
      },
      html: { kind: 'code', lang: 'txt', filename: 'robots.txt' },
      wordpress: { kind: 'code', lang: 'php', filename: 'botside-robots.php' },
      webflow: { kind: 'instructions', lang: 'md' },
      nextjs: { kind: 'code', lang: 'tsx', filename: 'app/robots.ts' },
    });
    expect(FIX_MATRIX['product-jsonld'].html).toEqual({
      kind: 'code',
      lang: 'html',
    });
    expect(Object.isFrozen(FIX_MATRIX['product-jsonld'].html)).toBe(true);
  });
});

describe('CONTRACT_CONTEXTS', () => {
  it('holds the default, the ten fixture, the blank and the all-hostile context, frozen', () => {
    expect(Object.keys(CONTRACT_CONTEXTS)).toEqual([
      'default',
      ...Object.keys(FIXTURE_CONTEXTS),
      'blank',
      'all-hostile',
    ]);
    expect(CONTRACT_CONTEXTS.default).toEqual(makeFixContext());
    expect(CONTRACT_CONTEXTS.hostile).toBe(FIXTURE_CONTEXTS.hostile);
    expect(CONTRACT_CONTEXTS.blank).toEqual(blankContext());
    expect(CONTRACT_CONTEXTS['all-hostile']).toEqual(hostileContext());
    expect(
      Object.isFrozen(CONTRACT_CONTEXTS.default.robots.blockedSearch),
    ).toBe(true);
  });
});

describe('describeFixContract', () => {
  describeFixContract(CORRECT);
});

describe('expectFixSnapshots', () => {
  // Records what the test would compare, without reading or writing a file. Chai's methods
  // refuse vi.spyOn (it reads their length), so the method is swapped by hand.
  function recordSnapshots(): { file: string; text: unknown }[] {
    const seen: { file: string; text: unknown }[] = [];
    const assertion = chai.Assertion.prototype as unknown as Record<
      string,
      unknown
    >;
    const original = assertion.toMatchFileSnapshot;
    assertion.toMatchFileSnapshot = function (this: object, file: string) {
      seen.push({ file, text: chai.util.flag(this, 'object') });
      return Promise.resolve();
    };
    onTestFinished(() => {
      assertion.toMatchFileSnapshot = original;
    });
    return seen;
  }

  it('compares each named context and platform with its file under lib/fixes/__snapshots__', async () => {
    const seen = recordSnapshots();
    const folder = fileURLToPath(
      new URL(
        '../../lib/fixes/__snapshots__/robots-ai-rules/',
        import.meta.url,
      ),
    );

    await expectFixSnapshots(CORRECT, ['default', 'all-hostile']);

    expect(seen.map((snapshot) => snapshot.file)).toEqual(
      [
        'default.shopify.liquid.txt',
        'default.wordpress.php.txt',
        'default.webflow.md.txt',
        'default.nextjs.tsx.txt',
        'default.html.txt.txt',
        'all-hostile.shopify.liquid.txt',
        'all-hostile.wordpress.php.txt',
        'all-hostile.webflow.md.txt',
        'all-hostile.nextjs.tsx.txt',
        'all-hostile.html.txt.txt',
      ].map((name) => `${folder}${name}`),
    );
    expect(seen[0].text).toBe(`${DEFAULT_LOOP}
--- caveats ---
${SHOPIFY_CAVEAT}
`);
    expect(seen[4].text).toBe(`User-agent: *
Allow: /

Sitemap: https://healthy.example/sitemap.xml

--- caveats ---

`);
  });

  it('refuses a name that is not a key of CONTRACT_CONTEXTS', async () => {
    recordSnapshots();

    await expect(expectFixSnapshots(CORRECT, ['nowhere'])).rejects.toThrow(
      'No contract context is called "nowhere"',
    );
  });
});
