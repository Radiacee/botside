import { listText } from '../audit/facts';
import type { FixContext, FixGenerator } from '../types';
import { jsonLdScript, placeholder } from './escape';
import { fixMeta } from './meta';

// Shopify: a complete Product block, rendered in place of the theme's
// `{{ product | structured_data }}` output (spec §9). It reads every value from the
// product and the store, so it is the same in every context (S1). Every value goes through
// `json`, every optional property starts with its comma after a property that is always
// there, and the whole block passes once through `replace: '<', escaped_lt` (S3, V6).
// Calibration: `image_url` returns a URL that starts with `//`, and prices are in hundredths.
const SHOPIFY_CODE = `{%- comment -%}
  Complete Product structured data for Google merchant listings: what the
  structured_data filter outputs, plus identifiers, the rating from Shopify's
  standard review metafields, and your return and shipping terms.
{%- endcomment -%}
{%- comment -%}
  Your terms. While a value is empty, that part is left out. Fill them in only
  with what your policy pages say: structured data must match the page.
{%- endcomment -%}
{%- liquid
  assign return_country = ''
  assign return_days = ''
  assign shipping_country = ''
  assign shipping_cost = ''

  assign rating = product.metafields.reviews.rating.value
  assign rating_count = product.metafields.reviews.rating_count.value
  assign currency = cart.currency.iso_code
  assign product_url = shop.url | append: product.url
  assign escaped_lt = '%5Cu003c' | url_decode
-%}
{%- capture offer_terms -%}
  {%- if return_country != blank and return_days != blank -%}
    ,"hasMerchantReturnPolicy": {
      "@type": "MerchantReturnPolicy",
      "applicableCountry": {{ return_country | json }},
      "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
      "merchantReturnDays": {{ return_days | plus: 0 | json }}
    }
  {%- endif -%}
  {%- if shipping_country != blank and shipping_cost != blank -%}
    ,"shippingDetails": {
      "@type": "OfferShippingDetails",
      "shippingRate": {
        "@type": "MonetaryAmount",
        "value": {{ shipping_cost | json }},
        "currency": {{ currency | json }}
      },
      "shippingDestination": {
        "@type": "DefinedRegion",
        "addressCountry": {{ shipping_country | json }}
      }
    }
  {%- endif -%}
{%- endcapture -%}
{%- assign single_fields = '' -%}
{%- capture variants_json -%}
  {%- for variant in product.variants -%}
    {%- capture variant_fields -%}
      {%- if variant.sku != blank -%}
        ,"sku": {{ variant.sku | json }}
      {%- endif -%}
      {%- if variant.barcode != blank -%}
        ,"gtin": {{ variant.barcode | json }}
      {%- endif -%}
      ,"offers": {
        "@type": "Offer",
        "url": {{ product_url | append: '?variant=' | append: variant.id | json }},
        "price": {{ variant.price | divided_by: 100.0 | json }},
        "priceCurrency": {{ currency | json }},
        "availability": {% if variant.available %}"https://schema.org/InStock"{% else %}"https://schema.org/OutOfStock"{% endif %}
        {{- offer_terms -}}
      }
    {%- endcapture -%}
    {%- if forloop.first -%}
      {%- assign single_fields = variant_fields -%}
    {%- else -%}
      ,
    {%- endif -%}
    {
      "@type": "Product",
      "name": {{ product.title | append: ' - ' | append: variant.title | json }}
      {{- variant_fields -}}
    }
  {%- endfor -%}
{%- endcapture -%}
{%- capture json_ld -%}
{
  "@context": "https://schema.org",
  "@type": {% if product.has_only_default_variant %}"Product"{% else %}"ProductGroup"{% endif %},
  "name": {{ product.title | json }},
  "url": {{ product_url | json }},
  "description": {{ product.description | strip_html | strip | truncate: 5000 | json }}
  {%- if product.featured_image -%}
    ,"image": {{ product.featured_image | image_url: width: 1200 | prepend: 'https:' | json }}
  {%- endif -%}
  {%- if product.vendor != blank -%}
    ,"brand": { "@type": "Brand", "name": {{ product.vendor | json }} }
  {%- endif -%}
  {%- if rating != blank and rating_count != blank -%}
    ,"aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": {{ rating.rating | json }},
      "bestRating": {{ rating.scale_max | json }},
      "ratingCount": {{ rating_count | json }}
    }
  {%- endif -%}
  {%- if product.has_only_default_variant -%}
    {{ single_fields }}
  {%- else -%}
    ,"productGroupID": {{ product.id | json }}
    ,"hasVariant": [{{ variants_json }}]
  {%- endif %}
}
{%- endcapture -%}
<script type="application/ld+json">
{{ json_ld | replace: '<', escaped_lt }}
</script>
`;

// WordPress: WooCommerce's filter, which changes what WooCommerce already prints and adds
// nothing it cannot read. The shape of `$markup` is an Appendix B item, so it takes one
// offer or a list and returns what it does not recognise untouched.
const WORDPRESS_CODE = `<?php
/**
 * Plugin Name: Botside product structured data
 * Description: Adds the SKU and your return and shipping terms to WooCommerce's Product structured data.
 */

add_filter( 'woocommerce_structured_data_product', 'botside_product_structured_data', 20, 2 );

function botside_product_structured_data( $markup, $product ) {
    if ( ! is_array( $markup ) || ! is_object( $product ) ) {
        return $markup;
    }

    // Your terms. While a value is empty, that part is left out. Fill them in
    // only with what your policy pages say: structured data must match the page.
    $return_country   = '';
    $return_days      = '';
    $shipping_country = '';
    $shipping_cost    = '';
    $currency         = '';

    if ( empty( $markup['sku'] ) && '' !== (string) $product->get_sku() ) {
        $markup['sku'] = (string) $product->get_sku();
    }

    if ( empty( $markup['offers'] ) || ! is_array( $markup['offers'] ) ) {
        return $markup;
    }

    // WooCommerce may pass one offer or a list of offers.
    $single = isset( $markup['offers']['@type'] );
    $offers = $single ? array( $markup['offers'] ) : $markup['offers'];

    foreach ( $offers as $index => $offer ) {
        if ( ! is_array( $offer ) ) {
            continue;
        }
        if ( '' !== $return_country && '' !== $return_days ) {
            $offer['hasMerchantReturnPolicy'] = array(
                '@type'                => 'MerchantReturnPolicy',
                'applicableCountry'    => $return_country,
                'returnPolicyCategory' => 'https://schema.org/MerchantReturnFiniteReturnWindow',
                'merchantReturnDays'   => (int) $return_days,
            );
        }
        if ( '' !== $shipping_country && '' !== $shipping_cost && '' !== $currency ) {
            $offer['shippingDetails'] = array(
                '@type'               => 'OfferShippingDetails',
                'shippingRate'        => array(
                    '@type'    => 'MonetaryAmount',
                    'value'    => $shipping_cost,
                    'currency' => $currency,
                ),
                'shippingDestination' => array(
                    '@type'          => 'DefinedRegion',
                    'addressCountry' => $shipping_country,
                ),
            );
        }
        $offers[ $index ] = $offer;
    }

    $markup['offers'] = $single ? $offers[0] : $offers;

    return $markup;
}
`;

// Next.js: a component that holds no value from the context, with the script element of
// node_modules/next/dist/docs/app/guides/json-ld.md. String.raw keeps the backslashes of
// the escape as they are.
const NEXTJS_CODE = String.raw`// Product structured data for a product page, built from the record the page shows.

type ProductJsonLdProps = {
  product: {
    name: string;
    description: string;
    url: string;
    images: string[];
    price: string;
    currency: string;
    inStock: boolean;
    brand?: string;
    sku?: string;
    gtin?: string;
    rating?: { value: number; count: number };
    returnPolicy?: { country: string; days: number };
    shipping?: { country: string; cost: string };
  };
};

export function ProductJsonLd({ product }: ProductJsonLdProps) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description,
    url: product.url,
    image: product.images,
    ...(product.brand && { brand: { '@type': 'Brand', name: product.brand } }),
    ...(product.sku && { sku: product.sku }),
    ...(product.gtin && { gtin: product.gtin }),
    ...(product.rating && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: product.rating.value,
        ratingCount: product.rating.count,
      },
    }),
    offers: {
      '@type': 'Offer',
      url: product.url,
      price: product.price,
      priceCurrency: product.currency,
      availability: product.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      ...(product.shipping && {
        shippingDetails: {
          '@type': 'OfferShippingDetails',
          shippingRate: {
            '@type': 'MonetaryAmount',
            value: product.shipping.cost,
            currency: product.currency,
          },
          shippingDestination: {
            '@type': 'DefinedRegion',
            addressCountry: product.shipping.country,
          },
        },
      }),
      ...(product.returnPolicy && {
        hasMerchantReturnPolicy: {
          '@type': 'MerchantReturnPolicy',
          applicableCountry: product.returnPolicy.country,
          returnPolicyCategory:
            'https://schema.org/MerchantReturnFiniteReturnWindow',
          merchantReturnDays: product.returnPolicy.days,
        },
      }),
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
      }}
    />
  );
}
`;

// HTML and Webflow: every value only the merchant knows is a placeholder (S5), so an
// unedited paste is invalid for Google instead of false. The nested types follow the
// brightside fixture's product page.
const TEMPLATE = {
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: placeholder('product name'),
  url: placeholder('product page url'),
  image: [placeholder('image url')],
  description: placeholder('description'),
  sku: placeholder('sku'),
  gtin: placeholder('barcode number'),
  brand: { '@type': 'Brand', name: placeholder('brand name') },
  aggregateRating: {
    '@type': 'AggregateRating',
    ratingValue: placeholder('average rating'),
    bestRating: placeholder('highest possible rating'),
    ratingCount: placeholder('number of ratings'),
  },
  offers: {
    '@type': 'Offer',
    url: placeholder('product page url'),
    price: placeholder('price as a number'),
    priceCurrency: placeholder('currency code'),
    availability: placeholder('availability url'),
    shippingDetails: {
      '@type': 'OfferShippingDetails',
      shippingRate: {
        '@type': 'MonetaryAmount',
        value: placeholder('shipping cost'),
        currency: placeholder('currency code'),
      },
      shippingDestination: {
        '@type': 'DefinedRegion',
        addressCountry: placeholder('country code'),
      },
    },
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: placeholder('country code'),
      returnPolicyCategory:
        'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: placeholder('number of days'),
    },
  },
};

const FILL_IN = `  Replace each value that starts with REPLACE_WITH_ with what the page shows.
  Availability is https://schema.org/InStock or https://schema.org/OutOfStock.
  Delete any line or block you cannot fill in (the barcode, the rating,
  shipping or returns) rather than guess: structured data must match the page.`;

const HTML_CODE = `<!--
  Product structured data for one product page.
${FILL_IN}
-->
${jsonLdScript(TEMPLATE)}
`;

const WEBFLOW_CODE = `<!--
  Product structured data for one product page, for its head custom code or
  its Schema markup setting.
${FILL_IN}
-->
${jsonLdScript(TEMPLATE)}
`;

const SHOPIFY_CAVEATS: readonly string[] = [
  "Save it as snippets/botside-product-jsonld.liquid and render it where your theme prints its product structured data: {% render 'botside-product-jsonld', product: product %}.",
  "Take the theme's own block out: search the theme for structured_data (the Horizon theme has it in sections/product-information.liquid). Leaving both in describes the product twice.",
  'Return and shipping terms stay out until you fill in the four values at the top. Enter only what your policy pages say.',
  "The rating appears only when your review app writes Shopify's standard reviews.rating and reviews.rating_count metafields.",
];
const HTML_CAVEAT =
  "Put it inside the page's <head> or <body>, once per product page, with that product's values.";
// The binding control is an Appendix B item, so it is not named.
const WEBFLOW_CAVEAT =
  "Paste it into the head custom code of your product page, or into the page's Schema markup setting if you use that. On a CMS template page, bind each value to the matching collection field in Webflow's editor instead of typing it.";
const WORDPRESS_PLACEMENT =
  "Add it as a small plugin, or paste everything below the first comment into your theme's functions.php.";
const NO_WOOCOMMERCE =
  'Botside did not detect WooCommerce on this site. This filter changes only the product data that WooCommerce prints, so without WooCommerce it does nothing.';
const WORDPRESS_TERMS =
  'Return and shipping terms stay out until you fill in the five values at the top of the function. Enter only what your policy pages say.';
const NEXTJS_CAVEAT =
  'Render <ProductJsonLd product={…} /> in your product page and pass it the same record the page displays.';

const SEO_PLUGIN_NAMES: Record<NonNullable<FixContext['seoPlugin']>, string> = {
  yoast: 'Yoast SEO',
  rankmath: 'Rank Math',
};

// What the product checks name as missing, and how the caveat says it: google.product-listing's
// `missingRequired`, then google.product-recommended's `missingRecommended`, each in this order.
const REQUIRED_PHRASES: Readonly<Record<string, string>> = {
  name: 'a name',
  image: 'an image',
  'offers.price': 'a price above zero',
  'offers.priceCurrency': 'a currency',
  'single Offer': 'a single offer instead of a price range',
};
const RECOMMENDED_PHRASES: Readonly<Record<string, string>> = {
  availability: 'availability',
  brand: 'a brand',
  identifier: 'a product identifier',
  description: 'a description',
  rating: 'ratings',
  shippingDetails: 'shipping details',
  hasMerchantReturnPolicy: 'a return policy',
};

// The phrases of the names that `names` holds; a name not in `phrases` is dropped (S2).
function knownPhrases(
  names: readonly string[],
  phrases: Readonly<Record<string, string>>,
): string[] {
  return Object.entries(phrases)
    .filter(([name]) => names.includes(name))
    .map(([, phrase]) => phrase);
}

// The caveat on what the scan found missing from the product's structured data; null when
// it found nothing it can name.
function missingCaveat(ctx: FixContext): string | null {
  const { product } = ctx;
  if (product === null) return null;
  if (product.missingRequired.includes('Product')) {
    return 'Botside found no Product structured data on the product page it read.';
  }
  const phrases = [
    ...knownPhrases(product.missingRequired, REQUIRED_PHRASES),
    ...knownPhrases(product.missingRecommended, RECOMMENDED_PHRASES),
  ];
  return phrases.length === 0
    ? null
    : `Botside found these missing from the product's structured data: ${listText(phrases)}.`;
}

function wordpressCaveats(ctx: FixContext): string[] {
  const caveats = [WORDPRESS_PLACEMENT];
  if (ctx.seoPlugin !== null) {
    caveats.push(
      `Botside saw ${SEO_PLUGIN_NAMES[ctx.seoPlugin]} on this site. SEO plugins can replace WooCommerce's product data, and then this filter changes nothing: view the page source after adding it, and use the plugin's schema settings if the data is unchanged.`,
    );
  }
  if (ctx.platform === 'wordpress' && !ctx.woocommerce) {
    caveats.push(NO_WOOCOMMERCE);
  }
  caveats.push(WORDPRESS_TERMS);
  return caveats;
}

export const fix: FixGenerator = {
  id: 'product-jsonld',
  generate: (ctx) => {
    const missing = missingCaveat(ctx);
    const withMissing = (caveats: readonly string[]): string[] =>
      missing === null ? [...caveats] : [...caveats, missing];
    return {
      ...fixMeta('product-jsonld'),
      snippets: {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'snippets/botside-product-jsonld.liquid',
          code: SHOPIFY_CODE,
          caveats: withMissing(SHOPIFY_CAVEATS),
        },
        html: {
          kind: 'code',
          lang: 'html',
          code: HTML_CODE,
          caveats: withMissing([HTML_CAVEAT]),
        },
        wordpress: {
          kind: 'code',
          lang: 'php',
          filename: 'botside-product-schema.php',
          code: WORDPRESS_CODE,
          caveats: withMissing(wordpressCaveats(ctx)),
        },
        webflow: {
          kind: 'code',
          lang: 'html',
          code: WEBFLOW_CODE,
          caveats: withMissing([WEBFLOW_CAVEAT]),
        },
        nextjs: {
          kind: 'code',
          lang: 'tsx',
          filename: 'components/product-json-ld.tsx',
          code: NEXTJS_CODE,
          caveats: withMissing([NEXTJS_CAVEAT]),
        },
      },
    };
  },
};
