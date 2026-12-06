import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAllowed, parseRobots } from '@/lib/parse/robots';
import { productDrop, renderLiquid, robotsDrops } from './liquid-render';
import { assertRobotsTxt } from './snippet-parsers';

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

describe('renderLiquid and robotsDrops', () => {
  it("print the robots.txt they were given through D1's default loop", () => {
    const robotsTxt = readFileSync(
      'fixtures/sites/tidewater/public/robots.txt',
      'utf8',
    );
    const rendered = renderLiquid(DEFAULT_LOOP, {
      robots: robotsDrops(robotsTxt),
    });
    const [before, after] = [parseRobots(robotsTxt), assertRobotsTxt(rendered)];
    for (const agent of ['*', 'Googlebot', 'adsbot-google', 'Nutch']) {
      for (const path of [
        '/',
        '/cart',
        '/policies/shipping-policy',
        '/products/x',
        '/search',
        '/collections/all?sort_by=price',
      ]) {
        expect(isAllowed(after, agent, path).allowed).toBe(
          isAllowed(before, agent, path).allowed,
        );
      }
    }
    expect(after.sitemaps).toEqual(['https://tidewater.example/sitemap.xml']);
  });

  it('decode a backslash with url_decode (V6) and refuse unknown filters', () => {
    expect(renderLiquid("{{ '%5Cu003c' | url_decode }}", {})).toBe('\\u003c');
    expect(() => renderLiquid('{{ 1 | not_a_filter }}', {})).toThrow();
  });

  it('give each user agent its own group, and the sitemap to the first * group', () => {
    const { default_groups } = robotsDrops(
      'User-agent: a\nUser-agent: b\nDisallow: /x\n\nUser-agent: *\nAllow: /\n\nUser-agent: *\nDisallow: /y\nSitemap: https://a.example/s.xml\n',
    );
    const groups = default_groups as {
      user_agent: object;
      rules: object[];
      sitemap: unknown;
    }[];

    expect(groups.map((group) => String(group.user_agent))).toEqual([
      'User-agent: a\n',
      'User-agent: b\n',
      'User-agent: *\n',
      'User-agent: *\n',
    ]);
    expect(groups.map((group) => group.rules.map(String))).toEqual([
      ['Disallow: /x\n'],
      ['Disallow: /x\n'],
      ['Allow: /\n'],
      ['Disallow: /y\n'],
    ]);
    expect(groups.map((group) => String(group.sitemap))).toEqual([
      '',
      '',
      'Sitemap: https://a.example/s.xml\n',
      '',
    ]);
    expect(groups[2].sitemap).toMatchObject({
      directive: 'Sitemap',
      value: 'https://a.example/s.xml',
    });
    expect(
      renderLiquid('{{ g.user_agent.value }}|{{ g.rules[0].directive }}', {
        g: groups[0],
      }),
    ).toBe('a|Disallow');
  });
});

describe('productDrop', () => {
  it('is a product with two variants, an image and review metafields', () => {
    const rendered = renderLiquid(
      [
        '{{ product.featured_image | image_url: width: 1200 }}',
        '{{ product.metafields.reviews.rating.value.rating }} of {{ product.metafields.reviews.rating.value.scale_max }}',
        '{{ product.metafields.reviews.rating_count.value }}',
        '{% for variant in product.variants %}{{ variant.sku }}:{{ variant.price }}{% unless forloop.last %},{% endunless %}{% endfor %}',
      ].join('\n'),
      { product: productDrop() },
    );

    expect(rendered).toBe(
      '//cdn.shop.example/files/amber-glow-candle.jpg?width=1200\n4.8 of 5\n23\nAGC-8:2800,AGC-16:4200',
    );
  });

  it('takes overrides for its top-level keys', () => {
    const product = productDrop({ vendor: '', featured_image: null });

    expect(product.vendor).toBe('');
    expect(product.featured_image).toBeNull();
    expect(product.variants).toEqual(productDrop().variants);
  });

  it('needs a width for image_url, as Shopify does', () => {
    expect(() =>
      renderLiquid('{{ product.featured_image | image_url }}', {
        product: productDrop(),
      }),
    ).toThrow(/width/);
  });
});
