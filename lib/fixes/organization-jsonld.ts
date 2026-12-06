import type { FixContext, FixGenerator } from '../types';
import { jsonLdScript, placeholder, safeJson, safeOrigin } from './escape';
import { fixMeta } from './meta';

// Shopify: read from the store settings, so the same in every context (S1), and printed on
// the home page only. The whole block passes once through `replace: '<', escaped_lt` (S3, V6).
const SHOPIFY_CODE = `{%- comment -%}
  Organization and WebSite structured data for the home page, read from your
  store settings.
{%- endcomment -%}
{%- if request.page_type == 'index' -%}
  {%- assign escaped_lt = '%5Cu003c' | url_decode -%}
  {%- capture json_ld -%}
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "name": {{ shop.name | json }},
        "url": {{ shop.url | json }}
        {%- if shop.brand.logo -%}
          ,"logo": {{ shop.brand.logo | image_url: width: 600 | prepend: 'https:' | json }}
        {%- endif -%}
      },
      {
        "@type": "WebSite",
        "name": {{ shop.name | json }},
        "url": {{ shop.url | json }}
      }
    ]
  }
  {%- endcapture -%}
  <script type="application/ld+json">
  {{ json_ld | replace: '<', escaped_lt }}
  </script>
{%- endif -%}
`;

// WordPress: read from the site settings, so the same in every context (S1). String.raw
// keeps the backslashes of the comment and of the newline escape as they are.
const WORDPRESS_CODE = String.raw`<?php
/**
 * Plugin Name: Botside organization structured data
 * Description: Adds Organization and WebSite structured data to the home page.
 */

add_action( 'wp_head', 'botside_organization_structured_data' );

function botside_organization_structured_data() {
    if ( ! is_front_page() ) {
        return;
    }

    $name = html_entity_decode( get_bloginfo( 'name' ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
    $url  = home_url( '/' );
    $data = array(
        '@context' => 'https://schema.org',
        '@graph'   => array(
            array(
                '@type' => 'Organization',
                'name'  => $name,
                'url'   => $url,
            ),
            array(
                '@type' => 'WebSite',
                'name'  => $name,
                'url'   => $url,
            ),
        ),
    );

    // JSON_HEX_TAG writes < and > as \u003C and \u003E, so no value can end
    // the script element.
    echo '<script type="application/ld+json">'
        . wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES )
        . '</script>' . "\n";
}
`;

// The comments of the HTML and Webflow snippets are static: the site name reaches a snippet
// only as data, through safeJson (S2).
const CHECK_VALUES = `  Check that the name and web address are those of the business, and replace
  any value that starts with REPLACE_WITH_.`;
const HTML_COMMENT = `<!--
  Organization and WebSite structured data for the home page.
${CHECK_VALUES}
-->`;
const WEBFLOW_COMMENT = `<!--
  Organization and WebSite structured data for the home page, for its head
  custom code or its Schema markup setting.
${CHECK_VALUES}
-->`;

// Every platform's caveats end with these two. The fix is also offered for a home page whose
// business data lacks a name or web address, which google.organization reads nested in a
// WebSite or WebPage node too, so the first one says to complete that data instead.
const EXISTING_DATA =
  'If your home page already has Organization or LocalBusiness data without a name or web address, perhaps inside its WebSite or WebPage data, complete that instead of adding this block.';
const LOCAL_BUSINESS =
  'If customers visit you at an address, the type LocalBusiness with that address describes you better than Organization.';

// The graph of the HTML, Webflow and Next.js snippets. The site name is the one scanned string
// that becomes snippet data, and it goes through safeJson and nowhere else.
function graph(ctx: FixContext): unknown {
  const name = ctx.siteName ?? placeholder('business name');
  const url = `${safeOrigin(ctx)}/`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', name, url },
      { '@type': 'WebSite', name, url },
    ],
  };
}

function htmlCode(comment: string, data: unknown): string {
  return `${comment}
${jsonLdScript(data)}
`;
}

// safeJson's output is also a TypeScript expression, so the site name is a data literal here
// too. String.raw keeps the backslashes of the escape as they are.
function nextjsCode(data: unknown): string {
  return String.raw`// Organization and WebSite structured data for the home page. Check that the
// name and web address are those of the business, and replace any value that
// starts with REPLACE_WITH_.

const organization = ${safeJson(data)};

export function OrganizationJsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(organization).replace(/</g, '\\u003c'),
      }}
    />
  );
}
`;
}

function caveats(...placement: string[]): string[] {
  return [...placement, EXISTING_DATA, LOCAL_BUSINESS];
}

export const fix: FixGenerator = {
  id: 'organization-jsonld',
  generate: (ctx) => {
    const data = graph(ctx);
    return {
      ...fixMeta('organization-jsonld'),
      snippets: {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'snippets/botside-organization-jsonld.liquid',
          code: SHOPIFY_CODE,
          caveats: caveats(
            "Save it as snippets/botside-organization-jsonld.liquid and render it in layout/theme.liquid before </head>: {% render 'botside-organization-jsonld' %}. It prints on the home page only.",
          ),
        },
        html: {
          kind: 'code',
          lang: 'html',
          code: htmlCode(HTML_COMMENT, data),
          caveats: caveats('Put it in the <head> of your home page.'),
        },
        wordpress: {
          kind: 'code',
          lang: 'php',
          filename: 'botside-organization-schema.php',
          code: WORDPRESS_CODE,
          caveats: caveats(
            "Add it as a small plugin, or paste everything below the first comment into your theme's functions.php.",
            'Leave it out if an SEO plugin already prints Organization data.',
          ),
        },
        webflow: {
          kind: 'code',
          lang: 'html',
          code: htmlCode(WEBFLOW_COMMENT, data),
          caveats: caveats(
            "Paste it into the home page's head custom code, or into its Schema markup setting.",
          ),
        },
        nextjs: {
          kind: 'code',
          lang: 'tsx',
          filename: 'components/organization-json-ld.tsx',
          code: nextjsCode(data),
          caveats: caveats('Render <OrganizationJsonLd /> on the home page.'),
        },
      },
    };
  },
};
