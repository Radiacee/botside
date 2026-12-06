import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jsonLdScript } from '@/lib/fixes/escape';
import type { Snippet } from '@/lib/types';
import { HOSTILE } from './fix-context';
import {
  assertHtml,
  assertInstructions,
  assertJson,
  assertLiquid,
  assertNextTypes,
  assertPhp,
  assertRobotsTxt,
  assertSnippet,
  assertTsx,
  evaluateTs,
  runPhp,
} from './snippet-parsers';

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

const PHP_FILTER =
  "<?php\nadd_filter( 'robots_txt', 'f', 20, 2 );\nfunction f( $output, $public ) { return $output; }";

const NEXT_CONFIG = (key: string) =>
  `import type { NextConfig } from 'next'; const c: NextConfig = { ${key}: /x/ }; export default c;`;

const STEPS = '1. Open the file.\n2. Save it.';
const ROBOTS_TXT =
  'User-agent: *\nAllow: /\n\nSitemap: https://a.example/sitemap.xml\n';

const NO_PHP = runPhp('<?php' + '\n', '1') === null;

// The app/robots.ts example of the Next.js docs that ship with the installed `next`.
function robotsTsExample(): string {
  const doc = readFileSync(
    'node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/robots.md',
    'utf8',
  );
  const match = /^```ts filename="app\/robots\.ts".*\n([\s\S]*?)^```$/m.exec(
    doc,
  );
  if (match === null) throw new Error('robots.md has no app/robots.ts example');
  return match[1];
}

describe('assertLiquid', () => {
  it.each([
    '{{ product.title | }}',
    '{{ 7*7 }}',
    '{{ }}',
    '{% assign x = %}',
    '{% if a == %}x{% endif %}',
    '{% if a %}x{% elsif %}y{% endif %}',
    '{% case x %}{% when %}a{% endcase %}',
    '{% for x in %}{% endfor %}',
    '{% frobnicate x %}',
    '{% render %}',
    '{% # note %}',
    '{% for group in robots.default_groups %}',
    '{{ a',
    '</script>',
    '<div><span></div>',
    HOSTILE,
  ])('rejects %j', (source) => {
    expect(() => assertLiquid(source)).toThrow(/^Liquid: /);
  });

  it.each([
    DEFAULT_LOOP,
    '{% if a %}x{% else %}y{% endif %}',
    '{%- liquid\nassign x = product.title\n-%}{{ x | json }}',
    '{% capture z %}x{% endcapture %}{{ z }}',
    '{% for variant in product.variants %}{{ variant.sku }}{% unless forloop.last %},{% endunless %}{% endfor %}',
  ])('accepts %j', (source) => {
    expect(() => assertLiquid(source)).not.toThrow();
  });

  it('names the problem and quotes the place', () => {
    expect(() => assertLiquid('<p>{{ product.title | }}</p>')).toThrow(
      'Liquid: output whose markup does not parse at "{{ product.title | }}"',
    );
    expect(() => assertLiquid('{% raw %}{{ x }}{% endraw %}')).toThrow(
      /^Liquid: a raw tag at "\{% raw %\}/,
    );
    expect(() => assertLiquid('a\n{{ b')).toThrow(/line 2.* at "\{\{ b"$/);
  });

  it('collects the lookups, filters, tags and assigned names in source order', () => {
    expect(assertLiquid(DEFAULT_LOOP)).toEqual({
      lookups: [
        'robots.default_groups',
        'group.user_agent',
        'group.rules',
        'rule',
        'group.sitemap',
      ],
      filters: [],
      tags: ['for', 'if'],
      assigned: ['group', 'rule'],
    });
    expect(
      assertLiquid(
        "{%- liquid\nassign x = product.title | append: '!'\n-%}{% capture z %}{{ x | json }}{% endcapture %}{% if z %}{{ z }}{% elsif x %}{% else %}{% endif %}",
      ),
    ).toEqual({
      lookups: ['product.title', 'x', 'z'],
      filters: ['append', 'json'],
      tags: ['liquid', 'assign', 'capture', 'if', 'elsif', 'else'],
      assigned: ['x', 'z'],
    });
  });

  it('reads the Liquid inside a script element', () => {
    expect(
      assertLiquid(
        '<script type="application/ld+json">{{ product | json }}</script>',
      ).lookups,
    ).toEqual(['product']);
  });
});

describe('assertPhp', () => {
  it.each([
    '<?php function ( { ',
    '<?php\nfunction ( { ',
    "<?php $a = 'abc;",
    "<?php\n$a = 'abc;",
    '<p>hi</p><?php echo 1;',
    '<?php echo 1; ?>tail',
    'echo 1;',
    '<?php\neval( $x );',
    "<?php\ninclude 'x.php';",
    '<?php\n`ls`;',
    '<?php\n$a = "abc $x;',
    '<?php\n$a = <<<EOT\nHello $x\n',
    "<?php\n$a = <<<'EOT'\nHello\n",
    HOSTILE,
  ])('rejects %j', (source) => {
    expect(() => assertPhp(source)).toThrow(/^PHP: /);
  });

  it('accepts a filter and collects the functions, methods and hooks it uses', () => {
    expect(assertPhp(PHP_FILTER)).toEqual({
      functions: ['add_filter'],
      methods: [],
      hooks: ['robots_txt'],
    });
    expect(
      assertPhp(
        "<?php\nadd_action( 'wp_head', function () {\n    echo esc_attr( $product->get_sku() ) . get_bloginfo( 'name' );\n} );",
      ),
    ).toEqual({
      functions: ['add_action', 'esc_attr', 'get_bloginfo'],
      methods: ['get_sku'],
      hooks: ['wp_head'],
    });
  });

  it.each([
    ['an interpolated string', '<?php\necho "<meta content=\\"$x\\">";\n'],
    ['a heredoc', '<?php\n$text = <<<EOT\nHello\nEOT;\n'],
    ['a heredoc with a variable', '<?php\n$text = <<<EOT\nHello $name\nEOT;\n'],
    ['a nowdoc', "<?php\n$text = <<<'EOT'\nHello $name\nEOT;\n"],
  ])(
    'accepts %s, whose literal parts have no quotes of their own',
    (_, source) => {
      expect(assertPhp(source)).toEqual({
        functions: [],
        methods: [],
        hooks: [],
      });
    },
  );

  it('collects a call inside an interpolated string', () => {
    expect(assertPhp('<?php\necho "SKU: {$product->get_sku()}";\n')).toEqual({
      functions: [],
      methods: ['get_sku'],
      hooks: [],
    });
  });

  it('names the problem and quotes the place', () => {
    expect(() => assertPhp("<?php\n$a = 1;\n$b = 'abc;")).toThrow(
      /^PHP: a string without its closing quote at "'abc;"$/,
    );
    expect(() => assertPhp('<?php\n$a = 1;\neval( $a );')).toThrow(
      /^PHP: eval at "eval\( \$a \);"$/,
    );
  });
});

describe('assertTsx and assertNextTypes', () => {
  it.each([
    'const a = ;',
    'const a = "abc',
    'export default function P() { return <div>; }',
    HOSTILE,
  ])('assertTsx rejects %j', (source) => {
    expect(() => assertTsx(source)).toThrow(/^TSX: /);
  });

  it('assertTsx accepts the app/robots.ts example of the Next.js docs', () => {
    expect(() => assertTsx(robotsTsExample())).not.toThrow();
  });

  it('assertNextTypes type-checks against the installed next', () => {
    expect(() =>
      assertNextTypes(NEXT_CONFIG('htmlLimitedBotz'), 'next.config.ts'),
    ).toThrow(/htmlLimitedBotz/);
    expect(() =>
      assertNextTypes(NEXT_CONFIG('htmlLimitedBots'), 'next.config.ts'),
    ).not.toThrow();
    expect(() =>
      assertNextTypes(robotsTsExample(), 'app/robots.ts'),
    ).not.toThrow();
  });
});

describe('evaluateTs', () => {
  it('returns the exports of the module', () => {
    const exports = evaluateTs(
      "export const a = 1; export default function f() { return 'x'; }",
    );

    expect(exports.a).toBe(1);
    expect((exports.default as () => string)()).toBe('x');
  });

  it('runs JSX through the React runtime', () => {
    const exports = evaluateTs(
      'export default function C() { return <p title="t">hi</p>; }',
    );
    const element = (
      exports.default as () => { type: string; props: Record<string, unknown> }
    )();

    expect(element.type).toBe('p');
    expect(element.props).toEqual({ title: 't', children: 'hi' });
  });

  it('refuses source that does not transpile', () => {
    expect(() => evaluateTs('const a = ;')).toThrow(/^TSX: /);
  });
});

describe('runPhp', () => {
  it.skipIf(NO_PHP)('prints the expression after running the snippet', () => {
    expect(
      runPhp(
        '<?php' + '\n' + 'function botside_two() { return 2; }',
        'botside_two()',
      ),
    ).toBe('2');
    expect(runPhp(PHP_FILTER, "f( 'kept', true )")).toBe('kept');
  });

  it.skipIf(NO_PHP)('throws on an error or a warning', () => {
    expect(() => runPhp('<?php' + '\n', 'botside_missing()')).toThrow(
      /botside_missing/,
    );
    expect(() => runPhp('<?php' + '\n', '$undefined')).toThrow(/undefined/i);
  });

  it.skipIf(!NO_PHP)('returns null without a php binary', () => {
    expect(runPhp('<?php' + '\n', '1')).toBeNull();
  });
});

describe('assertJson', () => {
  it.each(['{ "a": 1, }', HOSTILE])('rejects %j', (source) => {
    expect(() => assertJson(source)).toThrow(/^JSON: /);
  });

  it('accepts JSON and returns its value', () => {
    expect(assertJson('{ "a": 1 }')).toEqual({ a: 1 });
  });
});

describe('assertHtml', () => {
  it.each([
    '<script>alert(1)</script>',
    '<script type="application/ld+json">{ "a": }</script>',
    '<img src=x onerror=alert(1)>',
    '<meta content="x" onload="y">',
    jsonLdScript({}) + HOSTILE,
    'text <meta name="a" content="b">',
  ])('rejects %j', (source) => {
    expect(() => assertHtml(source)).toThrow(/^HTML: /);
  });

  it('returns the JSON-LD of the script elements', () => {
    expect(assertHtml(jsonLdScript({ name: HOSTILE })).jsonLd).toEqual([
      { name: HOSTILE },
    ]);
  });

  it('returns the title and the meta tags by name or property', () => {
    expect(
      assertHtml(
        '<!-- Head tags -->\n<title>x</title>\n<meta name="description" content="y">\n<meta property="og:title" content="z">\n<link rel="canonical" href="https://a.example/">\n',
      ),
    ).toEqual({
      jsonLd: [],
      meta: { description: 'y', 'og:title': 'z' },
      title: 'x',
    });
    expect(assertHtml('<meta name="robots" content="index">').title).toBeNull();
  });
});

describe('assertRobotsTxt', () => {
  it.each([
    'User-agent: *\nDisalow: /\n',
    'Disallow: /\n',
    'User-agent: *\rDisallow: /\n',
    'User-agent: *\n',
    'User-agent: GPTBot\nUser-agent: *bot\nDisallow: /\n',
    HOSTILE,
  ])('rejects %j', (source) => {
    expect(() => assertRobotsTxt(source)).toThrow(/^robots\.txt: /);
  });

  it('accepts a robots.txt and returns what parseRobots reads', () => {
    expect(assertRobotsTxt(ROBOTS_TXT)).toEqual({
      groups: [
        {
          userAgents: ['*'],
          rules: [{ type: 'allow', path: '/' }],
          contentSignals: {},
        },
      ],
      sitemaps: ['https://a.example/sitemap.xml'],
    });
    expect(() =>
      assertRobotsTxt(
        '# Signals\nUser-agent: *\nContent-Signal: ai-train=no\n',
      ),
    ).not.toThrow();
  });

  it('names the robots-parser disagreement', () => {
    // robots-parser reads `*bot` as `*`; Botside, like Google, names no crawler with it.
    expect(() =>
      assertRobotsTxt('User-agent: GPTBot\nUser-agent: *bot\nDisallow: /\n'),
    ).toThrow(
      'robots.txt: Botside allows / for * and robots-parser does not at "User-agent: *bot"',
    );
  });
});

describe('assertInstructions', () => {
  it.each([
    '1. Open the file.\n',
    '1. Open the file.\n3. Save it.\n',
    `${STEPS}\n\n\`\`\`txt\nUser-agent: *\nAllow: /\n`,
    `${STEPS}\n\n\`\`\`ruby\nputs 1\n\`\`\`\n`,
    `${STEPS}\n\n\`\`\`liquid\n{{ 7*7 }}\n\`\`\`\n`,
    '1. Add <meta name="robots"> to the head.\n2. Save it.\n',
    'Open the file.\n1. Open it.\n2. Save it.\n',
    `${STEPS}\n3. a\n4. b\n5. c\n6. d\n7. e\n8. f\n`,
  ])('rejects %j', (source) => {
    expect(() => assertInstructions(source)).toThrow(/^Instructions: /);
  });

  it('accepts numbered steps with continuations and code spans', () => {
    expect(assertInstructions(STEPS)).toEqual({ steps: 2, blocks: [] });
    expect(
      assertInstructions(
        '1. Open `robots.txt` in the root folder.\n   Remove `<meta name="robots">` if it is there.\n2. Save it.\n',
      ).steps,
    ).toBe(2);
  });

  it('accepts fenced blocks whose code passes the parser for their language', () => {
    expect(
      assertInstructions(`${STEPS}\n\n\`\`\`txt\n${ROBOTS_TXT}\`\`\`\n`),
    ).toEqual({
      steps: 2,
      blocks: [{ lang: 'txt', code: ROBOTS_TXT }],
    });
    expect(
      assertInstructions(
        `${STEPS}\n\n\`\`\`\`liquid\n{{ 'a \`\`\` b' }}\n\`\`\`\`\n`,
      ).blocks,
    ).toEqual([{ lang: 'liquid', code: "{{ 'a ``` b' }}\n" }]);
  });

  it('names the problem and quotes the place', () => {
    expect(() =>
      assertInstructions('1. Open the file.\n3. Save it.\n'),
    ).toThrow('Instructions: step 2 is numbered 3 at "3. Save it."');
    expect(() =>
      assertInstructions(`${STEPS}\n\n\`\`\`liquid\n{{ 7*7 }}\n\`\`\`\n`),
    ).toThrow(/^Instructions: in the liquid block: Liquid: /);
  });
});

describe('assertSnippet', () => {
  const code = (lang: Snippet['lang'], text: string): Snippet => ({
    kind: 'code',
    lang,
    code: text,
    caveats: [],
  });
  const instructions = (
    text: string,
    extra: Partial<Snippet> = {},
  ): Snippet => ({
    kind: 'instructions',
    lang: 'md',
    code: text,
    caveats: [],
    ...extra,
  });

  it('sends each kind and language to its parser', () => {
    expect(() => assertSnippet(code('liquid', DEFAULT_LOOP))).not.toThrow();
    expect(() => assertSnippet(code('liquid', '{{ 7*7 }}'))).toThrow(
      /^Liquid: /,
    );
    expect(() => assertSnippet(code('php', PHP_FILTER))).not.toThrow();
    expect(() => assertSnippet(code('php', HOSTILE))).toThrow(/^PHP: /);
    expect(() => assertSnippet(code('tsx', robotsTsExample()))).not.toThrow();
    expect(() => assertSnippet(code('tsx', HOSTILE))).toThrow(/^TSX: /);
    expect(() => assertSnippet(code('json', '{ "a": 1 }'))).not.toThrow();
    expect(() => assertSnippet(code('json', HOSTILE))).toThrow(/^JSON: /);
    expect(() =>
      assertSnippet(code('html', jsonLdScript({ a: 1 }))),
    ).not.toThrow();
    expect(() => assertSnippet(code('html', HOSTILE))).toThrow(/^HTML: /);
  });

  it('reads a txt snippet with a User-agent line as a robots.txt', () => {
    expect(() => assertSnippet(code('txt', ROBOTS_TXT))).not.toThrow();
    expect(() =>
      assertSnippet(code('txt', 'User-agent: *\nDisalow: /\n')),
    ).toThrow(/^robots\.txt: /);
  });

  it('reads an md snippet as an llms.txt with a title', () => {
    expect(() =>
      assertSnippet(
        code('md', '# Your site\n\n- [Home](https://your-site.example/)\n'),
      ),
    ).not.toThrow();
    expect(() => assertSnippet(code('md', 'No title here.\n'))).toThrow(
      /^Markdown: /,
    );
    expect(() =>
      assertSnippet(code('md', '<!doctype html><title>x</title>\n')),
    ).toThrow(/^Markdown: /);
  });

  it('wants instructions in Markdown, without a file name', () => {
    expect(() => assertSnippet(instructions(STEPS))).not.toThrow();
    expect(() => assertSnippet(instructions(STEPS, { lang: 'txt' }))).toThrow(
      /^Instructions: /,
    );
    expect(() =>
      assertSnippet(instructions(STEPS, { filename: 'a.md' })),
    ).toThrow(/^Instructions: /);
    expect(() => assertSnippet(instructions('1. Only one step.'))).toThrow(
      /^Instructions: /,
    );
  });
});
