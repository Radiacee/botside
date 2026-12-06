import { listText } from '../audit/facts';
import type { FixContext, FixGenerator, Snippet } from '../types';
import { htmlAttr, placeholder, safeJson, safeOrigin } from './escape';
import { fixMeta } from './meta';

// The five items of read.metadata-in-head, in its order.
const ITEMS = [
  'title',
  'description',
  'og:title',
  'og:description',
  'og:image',
] as const;
type Item = (typeof ITEMS)[number];

const PAGE_TITLE = placeholder('page title');
const SENTENCES = placeholder('one or two sentences');

const HTML_TAGS: Readonly<Record<Item, string>> = {
  title: `<title>${PAGE_TITLE}</title>`,
  description: `<meta name="description" content="${SENTENCES}">`,
  'og:title': `<meta property="og:title" content="${PAGE_TITLE}">`,
  'og:description': `<meta property="og:description" content="${SENTENCES}">`,
  'og:image': `<meta property="og:image" content="${placeholder('image url')}">`,
};

// How the Webflow steps name each item.
const WEBFLOW_NAMES: Readonly<Record<Item, string>> = {
  title: 'title',
  description: 'meta description',
  'og:title': 'title',
  'og:description': 'description',
  'og:image': 'image',
};

const SHOPIFY_CODE = `{%- comment -%}
  Title, meta description and Open Graph tags, read from the page's search
  engine listing fields.
{%- endcomment -%}
<title>{{ page_title }}</title>
{%- if page_description != blank %}
<meta name="description" content="{{ page_description | escape }}">
<meta property="og:description" content="{{ page_description | escape }}">
{%- endif %}
<meta property="og:site_name" content="{{ shop.name | escape }}">
<meta property="og:url" content="{{ canonical_url }}">
<meta property="og:title" content="{{ page_title | escape }}">
<meta property="og:type" content="{% if request.page_type == 'product' %}product{% else %}website{% endif %}">
{%- if page_image %}
<meta property="og:image" content="https:{{ page_image | image_url: width: 1200 }}">
{%- endif %}
`;

const SHOPIFY: Snippet = {
  kind: 'code',
  lang: 'liquid',
  filename: 'snippets/botside-meta-tags.liquid',
  code: SHOPIFY_CODE,
  caveats: [
    "Save it as snippets/botside-meta-tags.liquid and render it inside <head> in layout/theme.liquid: {% render 'botside-meta-tags' %}.",
    "Take the theme's own <title>, meta description and og: tags out first, so that each appears once.",
  ],
};

const WORDPRESS_CODE = `<?php
/**
 * Plugin Name: Botside meta tags
 * Description: Prints the meta description and Open Graph tags in the head of every page. Do not use it together with an SEO plugin that already prints these tags.
 */

add_action( 'wp_head', 'botside_meta_tags', 1 );

function botside_meta_tags() {
    $title       = wp_get_document_title();
    $description = is_singular() ? get_the_excerpt() : get_bloginfo( 'description' );
    $url         = is_singular() ? get_permalink() : home_url( '/' );

    if ( '' !== $description ) {
        echo '<meta name="description" content="' . esc_attr( wp_strip_all_tags( $description ) ) . '">' . "\\n";
        echo '<meta property="og:description" content="' . esc_attr( wp_strip_all_tags( $description ) ) . '">' . "\\n";
    }
    echo '<meta property="og:site_name" content="' . esc_attr( get_bloginfo( 'name' ) ) . '">' . "\\n";
    echo '<meta property="og:title" content="' . esc_attr( $title ) . '">' . "\\n";
    echo '<meta property="og:url" content="' . esc_url( $url ) . '">' . "\\n";
    echo '<meta property="og:type" content="website">' . "\\n";
    if ( is_singular() && has_post_thumbnail() ) {
        echo '<meta property="og:image" content="' . esc_url( get_the_post_thumbnail_url( null, 'large' ) ) . '">' . "\\n";
    }
}
`;

const SEO_PLUGINS: Readonly<
  Record<NonNullable<FixContext['seoPlugin']>, string>
> = {
  yoast: 'Yoast SEO',
  rankmath: 'Rank Math',
};

export const fix: FixGenerator = {
  id: 'meta-open-graph',
  generate: (ctx) => ({
    ...fixMeta('meta-open-graph'),
    snippets: {
      shopify: SHOPIFY,
      html: html(ctx),
      wordpress: wordpress(ctx),
      webflow: webflow(ctx),
      nextjs: nextjs(ctx),
    },
  }),
};

/** The items the scan found missing or only in the body; all five when it names none. */
function wanted(ctx: FixContext): { items: Item[]; generic: boolean } {
  const { missing, inBodyOnly } = ctx.metadata;
  const items = ITEMS.filter(
    (item) => missing.includes(item) || inBodyOnly.includes(item),
  );
  return items.length > 0
    ? { items, generic: false }
    : { items: [...ITEMS], generic: true };
}

function inBody(ctx: FixContext): boolean {
  return ITEMS.some((item) => ctx.metadata.inBodyOnly.includes(item));
}

// The scanned site name, or null when there is none or it is only white space.
function siteName(ctx: FixContext): string | null {
  return ctx.siteName === null || ctx.siteName.trim() === ''
    ? null
    : ctx.siteName;
}

function html(ctx: FixContext): Snippet {
  const { items, generic } = wanted(ctx);
  const lines = [
    "<!-- Put these inside <head>. Replace every REPLACE_WITH_ value with this page's own text. -->",
    ...items.map((item) => HTML_TAGS[item]),
  ];
  if (generic) {
    lines.push(
      '<meta property="og:type" content="website">',
      `<meta property="og:url" content="${placeholder('page url')}">`,
    );
    const name = siteName(ctx);
    if (name !== null) {
      lines.push(`<meta property="og:site_name" content="${htmlAttr(name)}">`);
    }
  }
  return {
    kind: 'code',
    lang: 'html',
    code: `${lines.join('\n')}\n`,
    caveats: inBody(ctx)
      ? [
          'Your page already has some of these tags in its body: move them into the head instead of adding a second copy.',
        ]
      : [
          "Paste these tags inside the head of the page, and take out any copies of them that the page's template already prints.",
        ],
  };
}

function wordpress(ctx: FixContext): Snippet {
  const caveats = [
    'Save it as wp-content/plugins/botside-meta-tags.php and activate the plugin in WordPress.',
    'WordPress prints the <title> itself, so this plugin adds only the meta description and Open Graph tags.',
  ];
  if (ctx.seoPlugin !== null) {
    const plugin = SEO_PLUGINS[ctx.seoPlugin];
    caveats.unshift(
      `This site uses ${plugin}, which prints these tags already: set the description and social image in ${plugin} instead of adding this plugin.`,
    );
  }
  return {
    kind: 'code',
    lang: 'php',
    filename: 'botside-meta-tags.php',
    code: WORDPRESS_CODE,
    caveats,
  };
}

function webflow(ctx: FixContext): Snippet {
  const { items } = wanted(ctx);
  const names = (list: readonly Item[]) =>
    listText(list.map((item) => WEBFLOW_NAMES[item]));
  const plain = items.filter((item) => !item.startsWith('og:'));
  const og = items.filter((item) => item.startsWith('og:'));
  const steps = ["In Webflow, open this page's settings."];
  if (plain.length > 0) steps.push(`Fill in the ${names(plain)}.`);
  if (og.length > 0) steps.push(`Fill in the Open Graph ${names(og)}.`);
  steps.push('Publish the site, then scan the page again.');
  return {
    kind: 'instructions',
    lang: 'md',
    code: `${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}\n`,
    caveats: [],
  };
}

function nextjs(ctx: FixContext): Snippet {
  const name = siteName(ctx) ?? placeholder('site name');
  const code = `import type { Metadata } from 'next';

// Merge these fields into the metadata export of your root layout.
export const metadata: Metadata = {
  metadataBase: new URL(${safeJson(safeOrigin(ctx))}),
  title: { default: ${safeJson(name)}, template: ${safeJson(`%s | ${name}`)} },
  description: ${safeJson(SENTENCES)},
  openGraph: {
    siteName: ${safeJson(name)},
    type: 'website',
    images: [${safeJson(placeholder('image path'))}],
  },
};
`;
  const caveats = [
    'Merge these fields into the metadata export that app/layout.tsx already has, and replace every REPLACE_WITH_ value.',
    'A page that exports its own metadata or generateMetadata overrides these fields for that page.',
  ];
  if (ctx.platform === 'nextjs' && inBody(ctx)) {
    caveats.push(
      'This page has metadata in the body, where Next.js streams it for some crawlers: the fix "Serve metadata in the head to AI crawlers" moves it into the head.',
    );
  }
  return {
    kind: 'code',
    lang: 'tsx',
    filename: 'app/layout.tsx',
    code,
    caveats,
  };
}
