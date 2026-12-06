import { listText } from '../audit/facts';
import type { FixContext, FixGenerator, Snippet } from '../types';
import { fixMeta } from './meta';
import { knownVendors } from './vocabulary';

const SHOPIFY_CODE = `{%- comment -%}
  Prints the product's rating as text, from Shopify's standard review
  metafields, so it is in the HTML without JavaScript.
{%- endcomment -%}
{%- liquid
  assign rating = product.metafields.reviews.rating.value
  assign rating_count = product.metafields.reviews.rating_count.value
-%}
{%- if rating != blank and rating_count != blank -%}
  <p class="botside-product-rating">
    Rated {{ rating.rating | round: 1 }} out of {{ rating.scale_max | round }}
    ({{ rating_count }} {% if rating_count == 1 %}review{% else %}reviews{% endif %})
  </p>
{%- endif -%}
`;

const INSTRUCTIONS = `1. Find out whether your review app can print the average rating and the number of reviews in the page's HTML on the server, and turn that setting on.
2. If it cannot, print them yourself from your own review data next to the product title, as plain text in the form \`X out of 5 (N reviews)\`.
3. Keep the review widget: the text goes beside it and replaces nothing.
4. Publish the change and scan the product page again.
`;

export const fix: FixGenerator = {
  id: 'reviews-server-rendered',
  generate: (ctx) => {
    const instructions = (): Snippet => ({
      kind: 'instructions',
      lang: 'md',
      code: INSTRUCTIONS,
      caveats: vendorCaveat(ctx),
    });
    return {
      ...fixMeta('reviews-server-rendered'),
      snippets: {
        shopify: {
          kind: 'code',
          lang: 'liquid',
          filename: 'snippets/botside-product-rating.liquid',
          code: SHOPIFY_CODE,
          caveats: [
            "Save it as snippets/botside-product-rating.liquid and render it near the product title: {% render 'botside-product-rating', product: product %}.",
            'Keep the widget: this adds text beside it and replaces nothing.',
            ...vendorCaveat(ctx),
            'The snippet prints a rating only when the review app writes the standard reviews.rating and reviews.rating_count metafields.',
          ],
        },
        html: instructions(),
        wordpress: instructions(),
        webflow: instructions(),
        nextjs: instructions(),
      },
    };
  },
};

// The review apps Botside detected, from its own list only (rule S2).
function vendorCaveat(ctx: FixContext): string[] {
  const vendors = knownVendors(ctx.reviews.vendors);
  if (vendors.length === 0) return [];
  const widgets =
    vendors.length === 1
      ? `a review widget from ${vendors[0]}`
      : `review widgets from ${listText(vendors)}`;
  return [
    `Botside saw ${widgets} on this page. Many review apps can also print the rating on the server: check the app's settings before adding code.`,
  ];
}
