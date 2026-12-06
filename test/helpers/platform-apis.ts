import type { LiquidUsage, PhpUsage } from './snippet-parsers';

/*
 * The platform APIs a snippet may use (rule S6), from the plan's "Platform API
 * allowlist". Each name carries the first source that confirms it:
 * A  spec Appendix A
 * P  Shopify's Liquid reference data (@shopify/theme-check-docs-updater 4.1.0)
 * D1-D5  the shopify.dev pages read by the planner
 * N  the Next.js docs or types in node_modules/next
 * C  not confirmed by any of these: on the calibration list
 * A new name needs a source and a row here.
 *
 * Next.js APIs (N) are not listed: assertNextTypes type-checks every use
 * against the installed package. Webflow has no code API: its snippets are
 * instructions and HTML for the site settings and custom code (A).
 */
export type ApiSource =
  'A' | 'P' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'N' | 'C';

export const SHOPIFY_LIQUID: {
  lookups: Record<string, ApiSource>;
  filters: Record<string, ApiSource>;
  tags: Record<string, ApiSource>;
} = {
  lookups: {
    'robots.default_groups': 'A',
    'group.user_agent': 'P',
    'group.user_agent.value': 'P',
    'group.rules': 'P',
    'group.sitemap': 'P',
    'rule.directive': 'P',
    'rule.value': 'P',
    'product.id': 'P',
    'product.title': 'P',
    'product.url': 'P',
    'product.description': 'P',
    'product.vendor': 'P',
    'product.featured_image': 'P',
    'product.variants': 'P',
    'product.has_only_default_variant': 'P',
    'product.metafields.reviews.rating.value': 'A',
    'product.metafields.reviews.rating.value.rating': 'A',
    'product.metafields.reviews.rating.value.scale_max': 'A',
    'product.metafields.reviews.rating_count.value': 'A',
    // The two metafield values, assigned to `rating` and `rating_count`.
    'rating.rating': 'A',
    'rating.scale_max': 'A',
    rating_count: 'A',
    'variant.id': 'P',
    'variant.title': 'P',
    'variant.sku': 'P',
    'variant.barcode': 'P',
    'variant.price': 'P',
    'variant.available': 'P',
    'shop.name': 'P',
    'shop.url': 'P',
    'shop.brand.logo': 'P',
    'cart.currency.iso_code': 'P',
    'request.page_type': 'P', // compared with 'index' and 'product'
    page_title: 'P',
    page_description: 'P',
    page_image: 'P',
    canonical_url: 'P',
    'agents.store_name': 'A',
    'agents.store_url': 'A',
    'agents.ucp_discovery_url': 'A',
    'agents.mcp_endpoint_url': 'A',
    'agents.ucp_versions': 'A',
    'agents.currency': 'A',
    'agents.sitemap_url': 'A',
    'forloop.first': 'P',
  },
  filters: {
    json: 'P',
    append: 'P',
    prepend: 'P',
    replace: 'P',
    url_decode: 'P',
    strip_html: 'P',
    strip: 'P',
    truncate: 'P',
    divided_by: 'P',
    plus: 'P',
    round: 'P',
    escape: 'P',
    image_url: 'P',
  },
  // A tag's end form is part of its node; `else` and `elsif` are branches.
  tags: {
    assign: 'P',
    capture: 'P',
    comment: 'P',
    for: 'P',
    if: 'P',
    unless: 'P',
    liquid: 'P',
    else: 'P',
    elsif: 'P',
  },
};

export const WORDPRESS_PHP: {
  hooks: Record<string, ApiSource>;
  functions: Record<string, ApiSource>;
  methods: Record<string, ApiSource>;
} = {
  hooks: {
    robots_txt: 'A', // ( $output, $public )
    woocommerce_structured_data_product: 'A', // ( $markup, $product )
    wp_head: 'C',
  },
  functions: {
    add_filter: 'C',
    add_action: 'C',
    get_bloginfo: 'C',
    home_url: 'C',
    is_front_page: 'C',
    is_singular: 'C',
    get_permalink: 'C',
    get_the_excerpt: 'C',
    has_post_thumbnail: 'C',
    get_the_post_thumbnail_url: 'C',
    wp_get_document_title: 'C',
    wp_strip_all_tags: 'C',
    wp_json_encode: 'C',
    esc_attr: 'C',
    esc_url: 'C',
  },
  methods: {
    get_sku: 'C', // $product->get_sku()
  },
};

// PHP's own functions that the allowlist names. `empty` is a language
// construct and JSON_HEX_TAG, JSON_HEX_AMP, JSON_UNESCAPED_SLASHES are
// constants: neither is a call, so neither needs a row. html_entity_decode
// (https://www.php.net/manual/en/function.html-entity-decode.php) undoes the
// entities WordPress stores in the blog name; ENT_QUOTES and ENT_HTML5 are
// constants too.
const PHP_BUILTINS: ReadonlySet<string> = new Set([
  'html_entity_decode',
  'is_array',
  'is_object',
]);

/** One line for each lookup, filter and tag of `usage` that is not on the allowlist. */
export function liquidApiProblems(usage: LiquidUsage): string[] {
  const paths = Object.keys(SHOPIFY_LIQUID.lookups);
  const assigned = new Set(usage.assigned);
  const listedPath = (lookup: string) =>
    assigned.has(lookup) ||
    paths.some((path) => path === lookup || path.startsWith(`${lookup}.`));
  return [
    ...unlisted('Liquid lookup', usage.lookups, listedPath),
    ...unlisted('Liquid filter', usage.filters, (name) =>
      Object.hasOwn(SHOPIFY_LIQUID.filters, name),
    ),
    ...unlisted('Liquid tag', usage.tags, (name) =>
      Object.hasOwn(SHOPIFY_LIQUID.tags, name),
    ),
  ];
}

/** One line for each function, method and hook of `usage` that is not on the allowlist. */
export function phpApiProblems(usage: PhpUsage): string[] {
  return [
    ...unlisted(
      'PHP function',
      usage.functions,
      (name) =>
        Object.hasOwn(WORDPRESS_PHP.functions, name) || PHP_BUILTINS.has(name),
    ),
    ...unlisted('PHP method', usage.methods, (name) =>
      Object.hasOwn(WORDPRESS_PHP.methods, name),
    ),
    ...unlisted('PHP hook', usage.hooks, (name) =>
      Object.hasOwn(WORDPRESS_PHP.hooks, name),
    ),
  ];
}

function unlisted(
  what: string,
  names: readonly string[],
  listed: (name: string) => boolean,
): string[] {
  return names
    .filter((name) => !listed(name))
    .map((name) => `${what} "${name}" is not on the allowlist`);
}
