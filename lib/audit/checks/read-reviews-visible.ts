import { detectWidgets } from '../../detect/widgets';
import type { CheckDefinition } from '../../types';
import type { ReadablePage } from '../context';
import {
  HTML_LIMIT,
  countText,
  listText,
  productPageName,
  readableProductContext,
} from '../facts';

// Rating text a crawler can read: "4.8 out of 5", "4.8/5", "23 reviews".
const RATING_TEXT = /\b\d(\.\d)?\s*(out of|\/)\s*5\b|\b\d+\s+reviews?\b/i;

export const check: CheckDefinition = {
  id: 'read.reviews-visible',
  group: 'read',
  title: 'Reviews are in the HTML',
  evidence: {
    level: 'strong',
    scope:
      'Browser-rendered widgets are invisible to crawlers that do not run JavaScript',
    sourceIds: ['vercel-ai-crawler', 'shopify-metafields'],
  },
  weight: 'medium',
  fixIds: ['reviews-server-rendered'],
  run: (s) => {
    const context = readableProductContext(s, 'product reviews');
    if (!context.ok) return context.outcome;
    const { page, where } = context;
    const name = productPageName(context);
    if (page.html === null) {
      return {
        status: 'unknown',
        summary: `Botside could not look for review widgets because the HTML of ${name.charAt(0).toLowerCase()}${name.slice(1)} is not available.`,
      };
    }
    const vendors = [
      ...new Set(
        detectWidgets({ html: page.html, facts: page.facts }).reviewLoaders.map(
          (loader) => loader.vendor,
        ),
      ),
    ];
    if (vendors.length === 0) {
      return {
        status: 'na',
        summary: `${name} has no review widget that Botside recognises, so this check does not apply.`,
        page: where,
      };
    }
    // "a widget from Okendo": no article has to agree with a vendor's name.
    const widgets =
      vendors.length === 1
        ? `a widget from ${vendors[0]}`
        : `widgets from ${listText(vendors)}`;
    const rating = readableRating(page);
    if (rating !== null) {
      return {
        status: 'pass',
        summary: `${name} loads its reviews through ${widgets}, and ${rating}, so crawlers can read a rating without running JavaScript.`,
        page: where,
        data: { vendors },
      };
    }
    // Past the size limit the page may still show a rating, so its absence is not known.
    if (page.result.truncated) {
      return {
        status: 'unknown',
        summary: `${name} is larger than the ${HTML_LIMIT} of HTML Botside reads, and the part it read shows no rating for the reviews it loads through ${widgets}, so it could not check whether crawlers can read one.`,
        page: where,
        data: { vendors },
      };
    }
    return {
      status: 'warn',
      summary: `${name} loads its reviews through ${widgets}, but its HTML shows no rating, so crawlers that do not run JavaScript cannot see them.`,
      page: where,
      fixIds: ['reviews-server-rendered'],
      data: { vendors },
    };
  },
};

/**
 * Where the page's HTML gives a crawler a rating, as a clause: the product's structured
 * data (an aggregate rating with a value or a count, or reviews), else its visible text.
 * Null when it gives none.
 */
function readableRating(page: ReadablePage): string | null {
  const rating = page.product?.rating ?? null;
  if (rating !== null && rating.value !== null) {
    const from =
      rating.count === null ? '' : ` from ${countText(rating.count, 'rating')}`;
    return `its structured data rates the product ${rating.value}${from}`;
  }
  if (rating !== null && rating.count !== null) {
    return `its structured data counts ${countText(rating.count, 'rating')}`;
  }
  const reviews = page.product?.reviewCount ?? 0;
  if (reviews > 0) {
    return `its structured data lists ${countText(reviews, 'review')}`;
  }
  const shown = RATING_TEXT.exec(page.facts.visibleText);
  return shown === null ? null : `its text shows "${shown[0]}"`;
}
