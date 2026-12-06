import type { PageFacts, WidgetDetection } from '../types';
import { attributeValues } from './html-scan';

// A class that a widget's container carries: the whole class name, or how it starts.
interface ClassRule {
  match: 'class' | 'class prefix';
  name: string;
}

// A review widget's loader (spec, review-widget loaders): text its script or container
// puts in the HTML, and the class its container may carry instead.
interface ReviewLoader {
  vendor: string;
  marker: string;
  className?: ClassRule;
}

const REVIEW_LOADERS: readonly ReviewLoader[] = [
  {
    vendor: 'Judge.me',
    marker: 'cdn.judge.me',
    className: { match: 'class prefix', name: 'jdgm-' },
  },
  {
    vendor: 'Yotpo',
    marker: 'staticw2.yotpo.com',
    className: { match: 'class', name: 'yotpo' },
  },
  { vendor: 'Loox', marker: 'loox.io' },
  { vendor: 'Stamped', marker: 'stamped.io' },
  {
    vendor: 'Okendo',
    marker: 'okendo.io',
    className: { match: 'class prefix', name: 'oke-' },
  },
  {
    vendor: 'Trustpilot',
    marker: 'widget.trustpilot.com',
    className: { match: 'class', name: 'trustpilot-widget' },
  },
  {
    vendor: 'Shopify Product Reviews',
    marker: 'shopify-product-reviews',
    className: { match: 'class prefix', name: 'spr-' },
  },
];

/** The review-widget vendors that detection can name, in the table's order. */
export const REVIEW_VENDORS: readonly string[] = REVIEW_LOADERS.map(
  (loader) => loader.vendor,
);

/**
 * The review-widget loaders on a page, in the table's order, each with the signal that
 * found it: the marker when present, else the class rule. Every signal is in the raw
 * HTML, so the page facts are not read.
 */
export function detectWidgets({
  html,
}: {
  html: string;
  facts: PageFacts;
}): WidgetDetection {
  let classes: Set<string> | undefined;
  const classNames = () => (classes ??= classNamesIn(html));
  const reviewLoaders: WidgetDetection['reviewLoaders'] = [];
  for (const { vendor, marker, className } of REVIEW_LOADERS) {
    if (html.includes(marker)) {
      reviewLoaders.push({ vendor, signal: marker });
    } else if (className && hasClass(html, className, classNames)) {
      reviewLoaders.push({
        vendor,
        signal: `${className.match} ${className.name}`,
      });
    }
  }
  return { reviewLoaders };
}

function hasClass(
  html: string,
  rule: ClassRule,
  classNames: () => Set<string>,
): boolean {
  // Reading every class attribute is needed only when the name occurs at all.
  if (!html.includes(rule.name)) return false;
  if (rule.match === 'class') return classNames().has(rule.name);
  for (const name of classNames()) {
    if (name.startsWith(rule.name)) return true;
  }
  return false;
}

function classNamesIn(html: string): Set<string> {
  const names = new Set<string>();
  for (const value of attributeValues(html, 'class')) {
    for (const name of value.split(/\s+/)) {
      if (name) names.add(name);
    }
  }
  return names;
}
