import type { CheerioAPI } from 'cheerio';
import { describe, expect, it } from 'vitest';
import { SampleBanner } from '@/app/report/sample/_banner';
import { AUTHOR } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { SOURCES } from '@/lib/data/sources';
import type { HeroDemo, SampleTeaser } from '@/lib/samples/hero';
import { HOSTILE } from '@/test/helpers/fix-context';
import { inertProblems, renderHtml } from '@/test/helpers/render';
import { AuthorCta } from './author-cta';
import { Differentiators } from './differentiators';
import { EvidencePolicy } from './evidence-policy';
import { Faq } from './faq';
import { Hero } from './hero';
import { SampleLinks } from './sample-links';

const TAGLINE = 'See your site from the bot side.';

function demoOf(overrides: Partial<HeroDemo> = {}): HeroDemo {
  return {
    brand: 'Sample Shop',
    host: 'sample-shop.example',
    path: '/products/thing',
    productName: 'Thing',
    price: '$12.50',
    excerpt: 'Sample Shop Thing Regular price Add to cart',
    chips: [
      { label: 'Product name', state: 'found', text: 'found' },
      { label: 'Price', state: 'jsonld-only', text: 'only in structured data' },
      { label: 'Reviews', state: 'not-in-html', text: 'not in the HTML' },
    ],
    sampleHref: '/report/sample/shopify-store',
    ...overrides,
  };
}

const TEASERS: SampleTeaser[] = [
  {
    slug: 'shopify-store',
    title: 'A Shopify product page',
    brand: 'Shop A',
    platformName: 'Shopify',
    finding: 'Several checks to fix',
    href: '/report/sample/shopify-store',
  },
  {
    slug: 'webflow-site',
    title: 'A Webflow business site',
    brand: 'Studio B',
    platformName: 'Webflow',
    finding: 'One check to fix',
    href: '/report/sample/webflow-site',
  },
  {
    slug: 'wordpress-store',
    title: 'A WordPress product page',
    brand: 'Shop C',
    platformName: 'WordPress',
    finding: 'Nothing to fix in the scored checks',
    href: '/report/sample/wordpress-store',
  },
];

// Every number copy may show (U10): the values of POLICY, as text.
const POLICY_NUMBERS = new Set(
  Object.values(POLICY)
    .flatMap((value) =>
      typeof value === 'object' ? Object.values(value) : [value],
    )
    .filter((value) => typeof value === 'number')
    .map(String),
);

// The numbers in the text of `$`, after the strings the props brought in are taken out.
function numbersIn($: CheerioAPI, fromProps: string[] = []): string[] {
  let text = $.root().text();
  for (const value of fromProps) text = text.replaceAll(value, ' ');
  return text.match(/\d+/g) ?? [];
}

describe('Hero', () => {
  it('has the tagline, the scan form, both halves and the caption', () => {
    const demo = demoOf();
    const $ = renderHtml(<Hero demo={demo} />);
    expect($('h1')).toHaveLength(1);
    expect($('h1').text()).toBe(TAGLINE);
    expect($('form[action="/report"]')).toHaveLength(1);
    expect($('form[action="/report"] [type="submit"]')).toHaveLength(1);
    expect($('form label').text()).toBe('Page to check');
    expect($('form [type="submit"]').text()).toBe('Scan this page');
    expect($('figure[data-ui="hero"]')).toHaveLength(1);
    expect($('[data-ui="hero-human"]')).toHaveLength(1);
    expect($('[data-ui="hero-bot"]')).toHaveLength(1);
    expect($('[data-ui="hero-bot"] [data-ui="chip"]')).toHaveLength(
      demo.chips.length,
    );
    expect($('figcaption').text()).toContain('fictional');
    expect($('figcaption a').attr('href')).toBe(demo.sampleHref);
    expect($('img')).toHaveLength(0);
  });

  it('draws the product card from the demo, with no control and no review number', () => {
    const $ = renderHtml(<Hero demo={demoOf()} />);
    const human = $('[data-ui="hero-human"]');
    expect(human.text()).toContain('WHAT YOUR CUSTOMERS SEE');
    expect(human.text()).toContain('Sample Shop');
    expect(human.text()).toContain('Thing');
    expect(human.text()).toContain('$12.50');
    expect(human.text()).toContain('Customer reviews');
    expect(human.text()).toContain('Add to cart');
    expect(human.find('button, a, input, select, textarea')).toHaveLength(0);
    expect(human.find('h1, h2, h3, h4, h5, h6')).toHaveLength(0);
    expect(human.text()).not.toMatch(/\d+ reviews?/i);
  });

  it('shows the bot side as a typed bot panel of the request', () => {
    const demo = demoOf();
    const $ = renderHtml(<Hero demo={demo} />);
    const bot = $('[data-ui="hero-bot"]');
    expect(bot.text()).toContain('WHAT THE BOT SEES');
    const panel = bot.find('[data-ui="bot-panel"]');
    expect(panel.attr('data-motion')).toBe('type');
    expect(panel.find('[data-part="title"]').text()).toBe(`GET ${demo.path}`);
    expect(panel.find('[data-part="meta"]').text()).toContain(demo.host);
    expect(panel.text()).toContain(demo.excerpt);
    expect(panel.text()).not.toContain(demo.price);
    const price = bot.find('[data-ui="chip"]').eq(1);
    expect(price.attr('data-state')).toBe('jsonld-only');
    expect(price.text()).toContain('only in structured data');
    const reviews = bot.find('[data-ui="chip"]').eq(2);
    expect(reviews.attr('data-state')).toBe('missing');
    expect(reviews.text()).toContain('not in the HTML');
  });

  it('keeps hostile scanned text inert', () => {
    const $ = renderHtml(
      <Hero
        demo={demoOf({
          excerpt: HOSTILE,
          brand: HOSTILE,
          productName: HOSTILE,
          chips: [{ label: HOSTILE, state: 'found', text: 'found' }],
        })}
      />,
    );
    expect(inertProblems($)).toEqual([]);
    expect($('[data-ui="hero-bot"]').text()).toContain(HOSTILE);
  });

  it('shows only POLICY numbers of its own', () => {
    const demo = demoOf();
    const $ = renderHtml(<Hero demo={demo} />);
    const fromProps = [demo.price, demo.excerpt, demo.path, demo.host];
    for (const n of numbersIn($, fromProps)) {
      expect(POLICY_NUMBERS).toContain(n);
    }
    expect($.root().text()).toContain(
      `at most ${POLICY.maxRequests} fetches, each following at most ${POLICY.maxRedirects} redirects`,
    );
  });
});

describe('SampleLinks', () => {
  it('links each teaser to its report', () => {
    const $ = renderHtml(<SampleLinks teasers={TEASERS} />);
    expect($('h2').text()).toBe('Sample reports');
    const links = $('a');
    expect(links.map((_, a) => $(a).attr('href')).get()).toEqual(
      TEASERS.map((teaser) => teaser.href),
    );
    links.each((index, a) => {
      expect($(a).text()).toBe(`Open the report: ${TEASERS[index]?.title}`);
    });
    for (const teaser of TEASERS) {
      expect($.root().text()).toContain(teaser.title);
      expect($.root().text()).toContain(
        `${teaser.brand} · ${teaser.platformName}`,
      );
      expect($.root().text()).toContain(teaser.finding);
    }
    expect(numbersIn($)).toEqual([]);
  });
});

describe('Differentiators', () => {
  it('has four entries under one heading', () => {
    const $ = renderHtml(<Differentiators />);
    expect($('h2').text()).toBe('Fixes, not scores. Evidence, not hype.');
    expect($('h3')).toHaveLength(4);
    expect(numbersIn($)).toEqual([]);
    $('[data-ui="cite"] a').each((_, a) => {
      expect(SOURCES_URLS).toContain($(a).attr('href'));
    });
  });
});

const SOURCES_URLS = new Set(Object.values(SOURCES).map((s) => s.url));

describe('EvidencePolicy', () => {
  it('shows the four stamps with their meaning and a methodology link', () => {
    const $ = renderHtml(<EvidencePolicy />);
    expect($('h2').text()).toBe('What the stamps mean');
    expect($('[data-ui="stamp"]')).toHaveLength(4);
    expect(
      $('[data-ui="stamp"]')
        .map((_, s) => $(s).attr('data-level'))
        .get(),
    ).toEqual(['required', 'strong', 'emerging', 'unproven']);
    expect($.root().text()).toContain('Never scored');
    expect($('a[href="/methodology"]').text()).toBe(
      'How the score is calculated',
    );
    expect(numbersIn($)).toEqual([]);
  });
});

describe('Faq', () => {
  it('has eight native disclosures with answers and sourced citations', () => {
    const $ = renderHtml(<Faq />);
    expect($('h2').text()).toBe('Questions');
    const details = $('details');
    expect(details).toHaveLength(8);
    details.each((_, d) => {
      expect($(d).find('summary').text().trim()).not.toBe('');
      expect($(d).find('[data-part="content"]').text().trim()).not.toBe('');
    });
    const cites = $('[data-ui="cite"] a');
    expect(cites.length).toBeGreaterThan(0);
    cites.each((_, a) => {
      expect(SOURCES_URLS).toContain($(a).attr('href'));
    });
    expect($('a[href="/bot"]').text()).toBe('About BotsideBot');
    expect($('a[href="/methodology"]').text()).toBe('Methodology');
    for (const n of numbersIn($)) expect(POLICY_NUMBERS).toContain(n);
    expect($.root().text()).toContain(`kept for ${POLICY.cacheHours} hours`);
    expect($.root().text()).toContain(
      `at most ${POLICY.maxRequests} fetches as BotsideBot, each following at most ${POLICY.maxRedirects} redirects`,
    );
    expect($.root().text()).toContain(
      `the product data sample adds up to ${POLICY.catalogRequests} more fetches`,
    );
    expect($.root().text()).toContain(
      `caps the score at ${POLICY.criticalCap}`,
    );
  });
});

describe('AuthorCta', () => {
  it('names the author and links to the hire page', () => {
    const $ = renderHtml(<AuthorCta />);
    expect($('h2').text()).toBe(`Built by ${AUTHOR.name}`);
    expect($(`a[href="${AUTHOR.hireUrl}"]`).text()).toBe('Hire the author');
    expect(numbersIn($)).toEqual([]);
  });
});

describe('SampleBanner', () => {
  it('says the site is fictional and the output real', () => {
    const $ = renderHtml(
      <SampleBanner brand="Sample Shop" host="sample-shop.example" />,
    );
    const banner = $('[data-ui="sample-banner"]');
    expect(banner).toHaveLength(1);
    expect(banner.text()).toContain(
      "Sample report. Sample Shop is a fictional site that ships with Botside, and sample-shop.example does not exist. Everything below is the engine's real output for it.",
    );
  });
});
