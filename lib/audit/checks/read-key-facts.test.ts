import { describe, expect, it } from 'vitest';
import { parseRobots } from '@/lib/parse/robots';
import type { OfferFacts, PageFacts, ProductFacts } from '@/lib/types';
import {
  type DeepPartial,
  failFetch,
  makePage,
  makeSnapshot,
  okFetch,
} from '@/test/helpers/snapshot';
import { check } from './read-key-facts';

const ORIGIN = 'https://healthy.example';
const PRODUCT_URL = `${ORIGIN}/products/speckled-mug`;
const DESCRIPTION =
  'A hand-thrown stoneware mug with a speckled glaze, fired twice for a glossy finish that lasts.';
const TEXT = `Speckled mug $18.00 In stock Add to cart ${DESCRIPTION}`;
const SHIPPING = `${ORIGIN}/policies/shipping-policy`;
const REFUND = `${ORIGIN}/policies/refund-policy`;
const POLICY_LINKS: PageFacts['links'] = [
  { href: `${ORIGIN}/collections/all`, text: 'Shop all' },
  { href: SHIPPING, text: 'Shipping policy' },
  { href: REFUND, text: 'Refund policy' },
];
const OFFER: OfferFacts = {
  type: 'Offer',
  price: 18,
  priceCurrency: 'USD',
  availability: 'InStock',
  hasShippingDetails: false,
  hasReturnPolicy: false,
};
const PRODUCT: DeepPartial<ProductFacts> = {
  name: 'Speckled mug',
  description: DESCRIPTION,
  offers: [OFFER],
};

interface ProductPageOptions {
  text?: string;
  links?: PageFacts['links'];
  product?: DeepPartial<ProductFacts> | null;
  /** Whether the body was cut off at the size limit, so its rest was never read. */
  truncated?: boolean;
}

/** A readable product page: every fact visible and two open policy links, unless overridden. */
function productPage({
  text = TEXT,
  links = POLICY_LINKS,
  product = PRODUCT,
  truncated = false,
}: ProductPageOptions = {}) {
  return makePage({
    url: PRODUCT_URL,
    result: okFetch(PRODUCT_URL, '<!doctype html>', { truncated }),
    facts: {
      h1: ['Speckled mug'],
      visibleText: text,
      wordCount: text.split(' ').length,
      links,
    },
    product,
  });
}

/** A store whose input page is the product page. */
function productInput(options: ProductPageOptions = {}, robots?: string) {
  return makeSnapshot({
    input: { url: PRODUCT_URL, pathAndQuery: '/products/speckled-mug' },
    siteType: 'store',
    pageType: 'product',
    page: productPage(options),
    ...(robots === undefined
      ? {}
      : { robots: { state: 'ok', file: parseRobots(robots) } }),
  });
}

describe('read.key-facts', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: { result: failFetch('timeout'), facts: null },
    });
    expect(check.run(s).status).toBe('unknown');
  });

  it('does not apply to a site that sells nothing', () => {
    const out = check.run(makeSnapshot());
    expect(out.status).toBe('na');
    expect(out.fixIds).toBeUndefined();
  });

  it('is unknown, asking for a product URL, when a store has no readable product page', () => {
    for (const productPage of [
      null,
      makePage({ url: PRODUCT_URL, result: failFetch('robots-disallowed') }),
    ]) {
      const out = check.run(
        makeSnapshot({ siteType: 'store', pageType: 'home', productPage }),
      );
      expect(out.status).toBe('unknown');
      expect(out.summary).toMatch(/product URL/);
    }
  });

  describe('fail', () => {
    it('fails when a fact is in neither the text nor the structured data', () => {
      const out = check.run(
        productInput({
          text: `Speckled mug Add to cart ${DESCRIPTION}`,
          product: { ...PRODUCT, offers: [{ ...OFFER, price: null }] },
        }),
      );
      expect(out.status).toBe('fail');
      expect(out.summary).toMatch(/price/);
      expect(out.fixIds).toBeUndefined();
      expect(out.data?.facts).toEqual({
        name: 'found',
        price: 'missing',
        availability: 'found',
        description: 'found',
      });
    });

    it('fails a missing fact even when the policies are blocked too', () => {
      const out = check.run(
        productInput(
          {
            text: `Speckled mug $18.00 ${DESCRIPTION}`,
            product: { name: 'Mug' },
          },
          'User-agent: *\nDisallow: /policies/\n',
        ),
      );
      expect(out.status).toBe('fail');
      expect(out.summary).toMatch(/availability/);
      expect(out.fixIds).toEqual(['robots-unblock-policies']);
    });
  });

  describe('warn', () => {
    it('warns when a fact is only in the structured data', () => {
      const out = check.run(
        productInput({ text: `Speckled mug In stock ${DESCRIPTION}` }),
      );
      expect(out.status).toBe('warn');
      expect(out.summary).toMatch(/price/);
      expect(out.summary).toMatch(/structured data/);
      expect(out.fixIds).toBeUndefined();
      expect(out.data?.facts).toMatchObject({ price: 'jsonld-only' });
    });

    it('warns when robots.txt blocks a policy link for the crawlers it does not name', () => {
      const out = check.run(
        productInput({}, 'User-agent: *\nDisallow: /policies/\n'),
      );
      expect(out.status).toBe('warn');
      expect(out.fixIds).toEqual(['robots-unblock-policies']);
      expect(out.summary).toMatch(
        /links to policy pages that robots\.txt blocks for crawlers it does not name \(\/policies\//,
      );
      expect(out.data).toEqual({
        facts: {
          name: 'found',
          price: 'found',
          availability: 'found',
          description: 'found',
        },
        policyLinks: [SHIPPING, REFUND],
        policiesBlocked: true,
      });
    });

    it('judges policy links by the * group, not by an AI bot group', () => {
      const out = check.run(
        productInput(
          {},
          'User-agent: GPTBot\nDisallow: /policies/\n\nUser-agent: *\nAllow: /\n',
        ),
      );
      expect(out.status).toBe('pass');
      expect(out.data?.policiesBlocked).toBe(false);
    });

    it('treats every policy link as blocked when robots.txt is unreachable', () => {
      const s = productInput();
      s.robots = { state: 'unreachable', file: null };
      const out = check.run(s);
      expect(out.data?.policiesBlocked).toBe(true);
      expect(out.fixIds).toEqual(['robots-unblock-policies']);
    });

    it('warns when the page links no policy', () => {
      const out = check.run(
        productInput({
          links: [{ href: `${ORIGIN}/about`, text: 'About' }],
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.summary).toMatch(/policy/);
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toMatchObject({
        policyLinks: [],
        policiesBlocked: false,
      });
    });
  });

  describe('pass', () => {
    it('passes visible facts with open policy links', () => {
      const out = check.run(productInput());
      expect(out.status).toBe('pass');
      expect(out.page).toBe('input');
      expect(out.fixIds).toBeUndefined();
      expect(out.data).toEqual({
        facts: {
          name: 'found',
          price: 'found',
          availability: 'found',
          description: 'found',
        },
        policyLinks: [SHIPPING, REFUND],
        policiesBlocked: false,
      });
    });
  });

  describe('policy links', () => {
    const linksOf = (links: PageFacts['links']) =>
      check.run(productInput({ links })).data?.policyLinks;

    it('matches the path case-insensitively', () => {
      expect(
        linksOf([
          { href: `${ORIGIN}/pages/Shipping`, text: 'Shipping' },
          { href: `${ORIGIN}/pages/RETURNS`, text: 'Returns' },
          { href: `${ORIGIN}/help/refunds`, text: 'Refunds' },
        ]),
      ).toEqual([
        `${ORIGIN}/pages/Shipping`,
        `${ORIGIN}/pages/RETURNS`,
        `${ORIGIN}/help/refunds`,
      ]);
    });

    it('looks at the path only', () => {
      expect(
        linksOf([
          { href: 'https://shipping.example/', text: 'Carrier' },
          { href: `${ORIGIN}/?ref=returns`, text: 'Home' },
          { href: `${ORIGIN}/about#shipping`, text: 'About' },
        ]),
      ).toEqual([]);
    });

    it('keeps the first four distinct pages', () => {
      expect(
        linksOf([
          { href: `${ORIGIN}/policies/privacy-policy`, text: 'Privacy' },
          { href: `${ORIGIN}/policies/privacy-policy#top`, text: 'Privacy' },
          { href: SHIPPING, text: 'Shipping' },
          { href: REFUND, text: 'Refunds' },
          { href: `${ORIGIN}/policies/terms-of-service`, text: 'Terms' },
          { href: `${ORIGIN}/pages/returns`, text: 'Returns' },
        ]),
      ).toEqual([
        `${ORIGIN}/policies/privacy-policy`,
        SHIPPING,
        REFUND,
        `${ORIGIN}/policies/terms-of-service`,
      ]);
    });

    it('judges links on the site that robots.txt redirected to', () => {
      // The audited host sends crawlers to www, robots.txt included.
      const www = 'https://www.healthy.example';
      const s = productInput(
        {
          links: [
            { href: `${www}/policies/shipping-policy`, text: 'Shipping' },
          ],
        },
        'User-agent: *\nDisallow: /policies/\n',
      );
      s.records.robots = {
        id: 'robots',
        url: `${ORIGIN}/robots.txt`,
        result: okFetch(`${www}/robots.txt`, 'User-agent: *', {
          headers: { 'content-type': 'text/plain' },
          redirects: [`${www}/robots.txt`],
        }),
      };
      const out = check.run(s);
      expect(out.status).toBe('warn');
      expect(out.data?.policiesBlocked).toBe(true);
    });

    it('lists policy links on another site without judging them by this robots.txt', () => {
      const help = 'https://help.other.example/policies/returns';
      const out = check.run(
        productInput(
          { links: [{ href: help, text: 'Returns' }] },
          'User-agent: *\nDisallow: /policies/\n',
        ),
      );
      expect(out.status).toBe('pass');
      expect(out.data).toMatchObject({
        policyLinks: [help],
        policiesBlocked: false,
      });
    });

    it('marks policy links on a site whose robots.txt was not read as not checked', () => {
      const help = 'https://help.other.example/policies/returns';
      const out = check.run(
        productInput({
          links: [
            { href: SHIPPING, text: 'Shipping' },
            { href: help, text: 'Returns' },
          ],
        }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).toMatch(
        /1 policy page that robots\.txt does not block, and 1 more on another address, whose robots\.txt Botside did not read\.$/,
      );
      expect(out.details).toContainEqual({
        label: 'Policy page',
        value: SHIPPING,
        status: 'pass',
      });
      expect(out.details).toContainEqual({
        label: 'Policy page',
        value: `${help} (robots.txt for that address not read)`,
        status: 'info',
      });
    });

    it('does not count unchecked policy links as open to crawlers', () => {
      const help = 'https://help.other.example/policies/returns';
      const out = check.run(
        productInput({ links: [{ href: help, text: 'Returns' }] }),
      );
      expect(out.status).toBe('pass');
      expect(out.summary).not.toMatch(/does not block/);
      expect(out.summary).toMatch(
        /1 policy page on another address, whose robots\.txt Botside did not read\.$/,
      );
    });
  });

  describe('a product page cut off at the size limit', () => {
    it('is unknown, not failed, when the part read shows a fact nowhere', () => {
      const out = check.run(
        productInput({
          text: `Speckled mug In stock ${DESCRIPTION}`,
          product: { ...PRODUCT, offers: [{ ...OFFER, price: null }] },
          truncated: true,
        }),
      );
      expect(out.status).toBe('unknown');
      expect(out.fixIds).toBeUndefined();
      expect(out.data?.facts).toEqual({
        name: 'found',
        price: 'unknown',
        availability: 'found',
        description: 'found',
      });
      expect(out.summary).toMatch(/price/);
      expect(out.summary).toMatch(/, so it could not be checked\.$/);
      expect(out.details).toContainEqual({
        label: 'Price',
        value: 'not in the part Botside read',
        status: 'unknown',
      });
    });

    it('says that the facts it could not see could not be checked', () => {
      const out = check.run(
        productInput({
          product: {
            ...PRODUCT,
            offers: [{ ...OFFER, price: null, availability: null }],
          },
          text: `Speckled mug ${DESCRIPTION}`,
          truncated: true,
        }),
      );
      expect(out.status).toBe('unknown');
      expect(out.summary).toMatch(/, so they could not be checked\.$/);
    });

    it('does not claim that the page links no policy, which may lie past the cut', () => {
      const out = check.run(productInput({ links: [], truncated: true }));
      expect(out.status).toBe('unknown');
      expect(out.summary).not.toMatch(/links to no/);
      expect(out.details).toContainEqual({
        label: 'Policy pages',
        value: 'none in the part Botside read',
        status: 'unknown',
      });
    });

    it('still warns about what it read, and names what it could not check', () => {
      const out = check.run(
        productInput({
          text: `Speckled mug ${DESCRIPTION}`,
          product: { ...PRODUCT, offers: [{ ...OFFER, availability: null }] },
          truncated: true,
        }),
      );
      expect(out.status).toBe('warn');
      expect(out.data?.facts).toMatchObject({
        price: 'jsonld-only',
        availability: 'unknown',
      });
      expect(out.summary).toMatch(/price only in structured data/);
      expect(out.summary).toMatch(/availability/);
    });

    it('passes when the part read shows every fact and an open policy link', () => {
      expect(check.run(productInput({ truncated: true })).status).toBe('pass');
    });
  });

  describe('sampled product page', () => {
    it('reads the sampled product page on a store home page', () => {
      const s = makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        robots: {
          state: 'ok',
          file: parseRobots('User-agent: *\nDisallow: /policies/\n'),
        },
        productPage: productPage(),
      });
      const out = check.run(s);
      expect(out.status).toBe('warn');
      expect(out.page).toBe('sample-product');
      expect(out.data?.policiesBlocked).toBe(true);
      expect(out.summary).toMatch(/sampled product page/);
    });
  });
});
