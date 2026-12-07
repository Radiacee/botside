import { platformName } from '../fixes/vocabulary';
import { samplePath, type SampleSlug } from '../pages';
import { FACT_STATE_LABELS } from '../report/labels';
import { reportSections } from '../report/sections';
import type { FactState } from '../types';
import type { SampleData } from './build';
import { HERO, SAMPLES, type SampleEntry } from './registry';

/** The landing page's hero: what a crawler reads on the Shopify sample's product page. */
export interface HeroDemo {
  brand: string;
  host: string;
  path: string;
  productName: string;
  price: string;
  excerpt: string; // the start of the bot view's excerpt, cut at a word, at most 420 characters
  chips: { label: string; state: FactState | 'not-in-html'; text: string }[];
  sampleHref: string;
}

/** A sample's card on the landing page; `finding` is counted from the report. */
export interface SampleTeaser {
  slug: SampleSlug;
  title: string;
  brand: string;
  platformName: string;
  finding: string;
  href: string;
}

const EXCERPT_MAX = 420;
const ELLIPSIS = '…';

/**
 * The hero of the landing page from the Shopify sample: the start of what a crawler reads,
 * the four key facts as the report states them, and a reviews chip when the report found
 * the reviews missing from the HTML.
 */
export function heroDemoFrom(data: SampleData): HeroDemo {
  const { report } = data;
  const chips: HeroDemo['chips'] = report.botView.facts.map((fact) => ({
    label: fact.label,
    state: fact.state,
    text: FACT_STATE_LABELS[fact.state],
  }));
  const reviews = report.checks.find(
    (check) => check.id === 'read.reviews-visible',
  );
  if (reviews?.status === 'warn' || reviews?.status === 'fail') {
    chips.push({
      label: 'Reviews',
      state: 'not-in-html',
      text: 'not in the HTML',
    });
  }
  const url = new URL(report.url);
  return {
    brand: SAMPLES[HERO.slug].brand,
    host: report.host,
    path: `${url.pathname}${url.search}`,
    productName: HERO.productName,
    price: HERO.price,
    excerpt: cutAtWord(report.botView.excerpt, EXCERPT_MAX),
    chips,
    sampleHref: samplePath(HERO.slug),
  };
}

/** A sample's teaser: its copy, the detected platform and how many scored checks need a fix. */
export function teaserFrom(entry: SampleEntry, data: SampleData): SampleTeaser {
  const toFix = reportSections(data.report).fixList.length;
  return {
    slug: entry.slug,
    title: entry.title,
    brand: entry.brand,
    platformName: platformName(data.report.detection.platform),
    finding:
      toFix === 0
        ? 'Nothing to fix in the scored checks'
        : `${toFix} ${toFix === 1 ? 'check' : 'checks'} to fix`,
    href: samplePath(entry.slug),
  };
}

// The text whole when it fits in `max` characters, else its start cut at the last whole word
// that leaves room for the ellipsis, without trailing punctuation, and the ellipsis.
function cutAtWord(text: string, max: number): string {
  const whole = text.trim();
  if (whole.length <= max) return whole;
  const room = whole.slice(0, max); // the ellipsis takes the last character
  const lastSpace = room.lastIndexOf(' ');
  const start =
    lastSpace > 0 ? room.slice(0, lastSpace) : room.slice(0, max - 1);
  return `${start.replace(/[\s,;:.\-–—]+$/u, '')}${ELLIPSIS}`;
}
