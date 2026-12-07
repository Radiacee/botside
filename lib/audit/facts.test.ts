import { describe, expect, it } from 'vitest';
import { THRESHOLDS } from '@/lib/config';
import type {
  FetchFail,
  FetchResult,
  OfferFacts,
  PageSnapshot,
  ProductFacts,
  Snapshot,
} from '@/lib/types';
import {
  type DeepPartial,
  failFetch,
  makePage,
  makeSnapshot,
  okFetch,
  robotsChallengedSnapshot,
} from '@/test/helpers/snapshot';
import {
  hasVisiblePrice,
  judgeableOrigins,
  listText,
  notRequested,
  productFactStates,
  readableProductContext,
  robotsChallenge,
  robotsProblem,
  unreadableReason,
} from './facts';

const PRODUCT_URL = 'https://shop.example/products/speckled-mug';
const DESCRIPTION =
  'A hand-thrown stoneware mug with a speckled glaze, fired twice for a glossy finish that lasts.';

function offer(overrides: Partial<OfferFacts> = {}): OfferFacts {
  return {
    type: 'Offer',
    price: null,
    priceCurrency: null,
    availability: null,
    hasShippingDetails: false,
    hasReturnPolicy: false,
    ...overrides,
  };
}

/** A product page whose visible text is `text`, with one h1 unless `h1` says otherwise. */
function productPage(
  text: string,
  product: DeepPartial<ProductFacts> | null = null,
  h1: string[] = ['Speckled mug'],
): PageSnapshot {
  return makePage({
    url: PRODUCT_URL,
    facts: {
      h1,
      visibleText: text,
      wordCount: text === '' ? 0 : text.split(' ').length,
    },
    product,
  });
}

function words(count: number): string {
  return Array.from({ length: count }, (_, i) => `word${i}`).join(' ');
}

describe('hasVisiblePrice', () => {
  it.each(['$18.00', '1.299,00 €', '₱1,299.00', '18 EUR', 'USD 18', '£5'])(
    'finds the price in %j',
    (text) => {
      expect(hasVisiblePrice(text)).toBe(true);
    },
  );

  it.each(['18 items', '2026', '5 stars'])('finds no price in %j', (text) => {
    expect(hasVisiblePrice(text)).toBe(false);
  });

  it.each([
    'US$18',
    'C$ 24.50',
    '18,00 $',
    '¥1,980',
    '1,980円',
    '19.000 ₫',
    '₹ 1,299',
    'Rs. 1,299',
    'kr 199',
    '199,- kr',
    '49,99 zł',
    '499 Kč',
    '99,99 lei',
    'CHF 49.90',
    '1 299,00 €',
    '1’299.00 CHF',
    'From $18 to $24',
    'Sale price £12.00 Regular price £16.00',
  ])('reads other price formats: %j', (text) => {
    expect(hasVisiblePrice(text)).toBe(true);
  });

  it.each([
    '16 AWG speaker wire',
    'SHOP ALL 25 ITEMS',
    'Size 10 US',
    '100% cotton',
    'EUROPE 2026',
    'Open Mo–Fr 9–18',
    'Save $$$ today',
    'USD only',
    '',
  ])('is not fooled by %j', (text) => {
    expect(hasVisiblePrice(text)).toBe(false);
  });

  it('reads a long page quickly', () => {
    const text = `${'1 2 3 '.repeat(200_000)}EUR`;
    const start = performance.now();
    expect(hasVisiblePrice(text)).toBe(true);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('productFactStates', () => {
  const visible = (text: string) => productFactStates(productPage(text));

  describe('name', () => {
    it('is found when the page has an h1', () => {
      expect(productFactStates(productPage('Speckled mug')).name).toBe('found');
    });

    it('is jsonld-only when only the product node has a name', () => {
      const page = productPage('', { name: 'Speckled mug' }, []);
      expect(productFactStates(page).name).toBe('jsonld-only');
    });

    it('does not count an h1 without text as a visible name', () => {
      const page = productPage('', { name: 'Speckled mug' }, ['']);
      expect(productFactStates(page).name).toBe('jsonld-only');
    });

    it('is missing otherwise', () => {
      expect(productFactStates(productPage('', null, [])).name).toBe('missing');
    });
  });

  describe('price', () => {
    it('is found when the visible text shows a price', () => {
      expect(visible('Speckled mug 1.299,00 € Add to cart').price).toBe(
        'found',
      );
    });

    it('is jsonld-only when only an offer has a price', () => {
      const page = productPage('Speckled mug', {
        offers: [offer({ price: 18, priceCurrency: 'USD' })],
      });
      expect(productFactStates(page).price).toBe('jsonld-only');
    });

    it('is missing when neither the text nor an offer has one', () => {
      const page = productPage('Speckled mug, 18 items left', {
        offers: [offer({ availability: 'InStock' })],
      });
      expect(productFactStates(page).price).toBe('missing');
    });
  });

  describe('availability', () => {
    it.each([
      'In stock',
      'Only 2 left — out of stock soon',
      'SOLD OUT',
      'Add to cart',
      'Add to bag',
      'Add to basket',
      'Pre-order now',
      'Preorder',
      'Currently unavailable',
    ])('is found when the visible text says %j', (text) => {
      expect(visible(text).availability).toBe('found');
    });

    it('is jsonld-only when only an offer has availability', () => {
      const page = productPage('Speckled mug', {
        offers: [offer({ availability: 'InStock' })],
      });
      expect(productFactStates(page).availability).toBe('jsonld-only');
    });

    it('is missing otherwise', () => {
      const page = productPage('Speckled mug', { offers: [offer()] });
      expect(productFactStates(page).availability).toBe('missing');
    });
  });

  describe('description', () => {
    it('is found when the start of the product description is in the text', () => {
      const page = productPage(`Speckled mug ${DESCRIPTION} Add to cart`, {
        description: DESCRIPTION,
      });
      expect(productFactStates(page).description).toBe('found');
    });

    it('compares only the first 60 normalised characters', () => {
      const shown = `${DESCRIPTION.slice(0, 60)} and a different ending.`;
      const page = productPage(shown, { description: DESCRIPTION });
      expect(productFactStates(page).description).toBe('found');
      const cut = productPage(DESCRIPTION.slice(0, 59), {
        description: DESCRIPTION,
      });
      expect(productFactStates(cut).description).toBe('jsonld-only');
    });

    it('ignores case, spacing, markup, entities and typographic quotes', () => {
      const page = productPage(
        'It’s a hand-thrown “stoneware” mug — speckled, glossy & made to last.',
        {
          description:
            '<p>It&#39;s a  HAND-THROWN "stoneware" mug -- speckled,</p>\n<p>glossy &amp; made to last.</p>',
        },
      );
      expect(productFactStates(page).description).toBe('found');
    });

    it('reads markup in the product description as the page shows it', () => {
      // Inline tags join words as on the page; any HTML entity decodes.
      const page = productPage(
        'Tasting notes: jasmine and bergamot. Café au lait glaze, fired twice.',
        {
          description:
            '<p><strong>Tasting notes</strong>: jasmine and bergamot. Caf&eacute; au lait glaze, fired twice.</p>',
        },
      );
      expect(productFactStates(page).description).toBe('found');
    });

    it('ignores where the product description breaks its words', () => {
      // Stripping the tags of `<p>…studio.</p><p>Speckled…</p>` leaves no space between.
      const page = productPage(
        'Hand-thrown in our studio. Speckled glaze, fired twice for a glossy finish.',
        {
          description:
            'Hand-thrown in our studio.Speckled glaze, fired twice for a glossy finish.',
        },
      );
      expect(productFactStates(page).description).toBe('found');
    });

    it('is jsonld-only when the product description is not in the text', () => {
      const page = productPage(words(400), { description: DESCRIPTION });
      expect(productFactStates(page).description).toBe('jsonld-only');
    });

    it('is found without a product description when the page has enough words', () => {
      const text = words(THRESHOLDS.thinTextWords);
      expect(visible(text).description).toBe('found');
      expect(productFactStates(productPage(text, {})).description).toBe(
        'found',
      );
    });

    it('is missing without a product description on a thin page', () => {
      expect(visible(words(THRESHOLDS.thinTextWords - 1)).description).toBe(
        'missing',
      );
    });

    it('treats a description of markup alone as no description', () => {
      const page = productPage(words(20), { description: '<p> </p>' });
      expect(productFactStates(page).description).toBe('missing');
    });
  });

  it('reads every fact from structured data when the page has no facts', () => {
    const page = makePage({
      facts: null,
      product: {
        name: 'Speckled mug',
        description: DESCRIPTION,
        offers: [offer({ price: 18, availability: 'InStock' })],
      },
    });
    expect(productFactStates(page)).toEqual({
      name: 'jsonld-only',
      price: 'jsonld-only',
      availability: 'jsonld-only',
      description: 'jsonld-only',
    });
  });

  describe('on a page cut off at the size limit', () => {
    /** A product page whose body was cut off, so its rest was never read. */
    function cutOff(
      text: string,
      product: DeepPartial<ProductFacts> | null,
      h1: string[],
    ): PageSnapshot {
      return makePage({
        url: PRODUCT_URL,
        result: { truncated: true },
        facts: { h1, visibleText: text, wordCount: text.split(' ').length },
        product,
      });
    }

    it('says unknown, never missing, for a fact it did not find', () => {
      expect(productFactStates(cutOff('Speckled mug', null, []))).toEqual({
        name: 'unknown',
        price: 'unknown',
        availability: 'unknown',
        description: 'unknown',
      });
    });

    it('still reports facts in the text, or only in structured data', () => {
      const page = cutOff(
        'Speckled mug $18.00',
        {
          name: 'Speckled mug',
          description: DESCRIPTION,
          offers: [offer({ availability: 'InStock' })],
        },
        ['Speckled mug'],
      );
      expect(productFactStates(page)).toEqual({
        name: 'found',
        price: 'found',
        availability: 'jsonld-only',
        description: 'jsonld-only',
      });
    });
  });
});

describe('listText', () => {
  it('joins items in plain English', () => {
    expect(listText([])).toBe('');
    expect(listText(['GPTBot'])).toBe('GPTBot');
    expect(listText(['GPTBot', 'ClaudeBot'])).toBe('GPTBot and ClaudeBot');
    expect(listText(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('joins with "or" when asked', () => {
    expect(listText(['price', 'availability'], Infinity, 'or')).toBe(
      'price or availability',
    );
  });

  it('shortens a long list', () => {
    expect(listText(['a', 'b', 'c', 'd', 'e'], 3)).toBe('a, b, c and 2 more');
    expect(listText(['a', 'b', 'c', 'd'], 3)).toBe('a, b, c and 1 more');
    expect(listText(['a', 'b', 'c'], 3)).toBe('a, b and c');
  });
});

describe('unreadableReason', () => {
  const reason = (page: PageSnapshot) => unreadableReason(makeSnapshot(), page);

  it('names what kept the page from being read', () => {
    expect(reason(makePage({ result: failFetch('timeout') }))).toBe(
      'it timed out',
    );
    expect(reason(makePage({ result: failFetch('budget-exceeded') }))).toBe(
      'the scan reached its time or request limit first',
    );
    expect(
      reason(
        makePage({ result: okFetch(PRODUCT_URL, 'gone', { status: 404 }) }),
      ),
    ).toBe('it answered with HTTP 404');
    expect(
      reason(
        makePage({
          challenge: { challenged: true, vendor: 'Cloudflare', signal: 'x' },
        }),
      ),
    ).toBe('Cloudflare served a bot challenge instead');
    expect(
      reason(
        makePage({
          challenge: { challenged: true, vendor: null, signal: 'status 429' },
        }),
      ),
    ).toBe('a bot challenge was served instead');
    expect(reason(makePage({ facts: null }))).toBe('it is not an HTML page');
  });

  it('tells a robots.txt rule from an unreachable robots.txt', () => {
    const page = makePage({ result: failFetch('robots-disallowed') });
    expect(reason(page)).toBe('robots.txt disallows it');
    expect(
      unreadableReason(
        makeSnapshot({ robots: { state: 'unreachable', file: null } }),
        page,
      ),
    ).toBe('robots.txt could not be fetched');
  });

  it('names the site, not robots.txt, when robots.txt failed as the page request would', () => {
    const page = makePage({ result: failFetch('robots-disallowed') });
    const robotsEnded = (result: ReturnType<typeof failFetch>) =>
      makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          ...makeSnapshot().records,
          robots: {
            id: 'robots',
            url: 'https://healthy.example/robots.txt',
            result,
          },
        },
      });
    expect(unreadableReason(robotsEnded(failFetch('dns')), page)).toBe(
      'the site could not be reached (its domain name could not be found)',
    );
    expect(unreadableReason(robotsEnded(failFetch('tls')), page)).toBe(
      'the site could not be reached (the secure connection to it failed)',
    );
    expect(unreadableReason(robotsEnded(failFetch('timeout')), page)).toBe(
      'robots.txt could not be fetched',
    );
  });
});

describe('robotsChallenge', () => {
  it('names the bot challenge a known service served for robots.txt', () => {
    expect(robotsChallenge(robotsChallengedSnapshot())).toEqual({
      challenged: true,
      vendor: 'Vercel',
      signal: 'header x-vercel-mitigated: challenge',
    });
  });

  it('is null for a robots.txt that answered with an error, a bare 429 included', () => {
    const robotsAnswered = (status: number) =>
      makeSnapshot({
        robots: { state: 'unreachable', file: null },
        records: {
          robots: {
            id: 'robots',
            url: 'https://healthy.example/robots.txt',
            result: okFetch('https://healthy.example/robots.txt', 'Busy', {
              status,
              headers: { 'content-type': 'text/plain' },
            }),
          },
        },
      });
    expect(robotsChallenge(robotsAnswered(429))).toBeNull();
    // A site's own 503 page that carries an injected detection script names no challenge.
    const injected = makeSnapshot({
      robots: { state: 'unreachable', file: null },
      records: {
        robots: {
          id: 'robots',
          url: 'https://healthy.example/robots.txt',
          result: okFetch(
            'https://healthy.example/robots.txt',
            "<!doctype html><html><head><title>Down for maintenance</title></head><body><script src='/cdn-cgi/challenge-platform/scripts/jsd/main.js'></script></body></html>",
            { status: 503 },
          ),
        },
      },
    });
    expect(robotsChallenge(injected)).toBeNull();
    expect(robotsChallenge(robotsAnswered(503))).toBeNull();
    expect(robotsChallenge(makeSnapshot())).toBeNull();
  });

  it('gives the reason the checks state for a page and a file not requested', () => {
    const s = robotsChallengedSnapshot();
    expect(unreadableReason(s, s.page)).toBe(
      'Vercel served a bot challenge instead of robots.txt',
    );
    expect(notRequested(s, 'llms')).toEqual({
      why: ', because Vercel served a bot challenge instead of robots.txt',
    });
    expect(robotsProblem(s)).toBe(
      'could not be read because Vercel served a bot challenge instead (HTTP 429)',
    );
  });
});

describe('judgeableOrigins', () => {
  const INPUT = 'https://healthy.example';
  const robotsAt = (url: string) =>
    okFetch(url, 'User-agent: *', {
      headers: { 'content-type': 'text/plain' },
    });

  it('is the input origin when robots.txt was served there', () => {
    expect(
      judgeableOrigins(INPUT, robotsAt('https://healthy.example/robots.txt')),
    ).toEqual([INPUT]);
  });

  it('adds the origin robots.txt was served from after a redirect', () => {
    expect(
      judgeableOrigins(
        INPUT,
        robotsAt('https://www.healthy.example/robots.txt'),
      ),
    ).toEqual([INPUT, 'https://www.healthy.example']);
  });

  it('is the input origin alone when robots.txt was not served', () => {
    expect(judgeableOrigins(INPUT, failFetch('timeout'))).toEqual([INPUT]);
    expect(judgeableOrigins(INPUT, undefined)).toEqual([INPUT]);
  });
});

describe('readableProductContext', () => {
  const store = { siteType: 'store', pageType: 'product' } as const;

  it('returns the input page when it is the product page', () => {
    const s = makeSnapshot(store);
    expect(readableProductContext(s, 'product facts')).toEqual({
      ok: true,
      page: s.page,
      where: 'input',
    });
  });

  it('returns the sampled product page on another page of a store', () => {
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'home',
      productPage: { url: PRODUCT_URL },
    });
    expect(readableProductContext(s, 'product facts')).toEqual({
      ok: true,
      page: s.productPage,
      where: 'sample-product',
    });
  });

  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({ ...store, page: { result: failFetch('dns') } });
    expect(readableProductContext(s, 'product facts')).toMatchObject({
      ok: false,
      outcome: { status: 'unknown' },
    });
  });

  it('does not apply to a site that sells nothing', () => {
    expect(
      readableProductContext(makeSnapshot(), 'product facts'),
    ).toMatchObject({ ok: false, outcome: { status: 'na' } });
  });

  it('is unknown, asking for a product URL, when a store has no readable product page', () => {
    const none = readableProductContext(
      makeSnapshot({ siteType: 'store', pageType: 'home' }),
      'product facts',
    );
    expect(none).toMatchObject({ ok: false, outcome: { status: 'unknown' } });
    expect(!none.ok && none.outcome.summary).toMatch(/product URL/);
    const unreadable = readableProductContext(
      makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        productPage: { url: PRODUCT_URL, result: failFetch('timeout') },
      }),
      'product facts',
    );
    expect(unreadable).toMatchObject({
      ok: false,
      outcome: { status: 'unknown' },
    });
    expect(!unreadable.ok && unreadable.outcome.summary).toMatch(/product URL/);
  });

  describe('a sampled product page that is noindex', () => {
    const noindexSample = (noindexSamples: string[]) =>
      makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        productPage: {
          url: PRODUCT_URL,
          result: { finalUrl: PRODUCT_URL },
          facts: { robotsDirectives: ['noindex', 'nofollow'] },
        },
        noindexSamples,
      });

    it('is unknown, and says the sampled page is noindex', () => {
      expect(
        readableProductContext(noindexSample([]), 'product facts'),
      ).toEqual({
        ok: false,
        outcome: {
          status: 'unknown',
          summary: `The sampled product page (${PRODUCT_URL}) asks search engines not to index it (noindex), so it is not one shoppers find in search; scan a product URL to check its product facts.`,
        },
      });
    });

    it('says so when every product page Botside sampled is noindex', () => {
      const first = 'https://shop.example/products/bundle-checkout';
      expect(
        readableProductContext(noindexSample([first]), 'product facts'),
      ).toEqual({
        ok: false,
        outcome: {
          status: 'unknown',
          summary: `Botside sampled 2 product pages on this store (${first} and ${PRODUCT_URL}), and each asks search engines not to index it (noindex), so neither is one shoppers find in search; scan a product URL to check its product facts.`,
        },
      });
    });

    it('reads it when the X-Robots-Tag header says noindex, as when the meta tag does', () => {
      const s = makeSnapshot({
        siteType: 'store',
        pageType: 'home',
        productPage: {
          url: PRODUCT_URL,
          result: {
            finalUrl: PRODUCT_URL,
            headers: {
              'content-type': 'text/html',
              'x-robots-tag': 'noindex',
            },
          },
        },
      });
      expect(readableProductContext(s, 'product facts')).toMatchObject({
        ok: false,
        outcome: { status: 'unknown' },
      });
    });

    it('still reads the product page that was scanned, noindex or not', () => {
      const s = makeSnapshot({
        siteType: 'store',
        pageType: 'product',
        page: { facts: { robotsDirectives: ['noindex'] } },
      });
      expect(readableProductContext(s, 'product facts')).toMatchObject({
        ok: true,
        where: 'input',
      });
    });
  });
});

describe('notRequested', () => {
  const ORIGIN = 'https://healthy.example';
  const LLMS_URL = `${ORIGIN}/llms.txt`;

  // A snapshot whose llms.txt record holds `result` (no record when undefined).
  function withLlms(result: FetchResult | undefined): Snapshot {
    const records = { ...makeSnapshot().records };
    if (result === undefined) delete records.llms;
    else records.llms = { id: 'llms', url: LLMS_URL, result };
    return makeSnapshot({ records });
  }
  const disallowed = (url: string): FetchFail => ({
    ok: false,
    code: 'robots-disallowed',
    url,
    ms: 0,
  });
  // The snapshot `s` with robots.txt unreachable, its request having ended in `robots`.
  function robotsUnreachable(s: Snapshot, robots: FetchResult): Snapshot {
    return {
      ...s,
      robots: { state: 'unreachable', file: null },
      records: {
        ...s.records,
        robots: { id: 'robots', url: `${ORIGIN}/robots.txt`, result: robots },
      },
    };
  }

  it('is the empty reason when there is no record', () => {
    expect(notRequested(withLlms(undefined), 'llms')).toEqual({ why: '' });
  });

  it.each([200, 404, 503])(
    'is null for a successful fetch (HTTP %i)',
    (status) => {
      const result = okFetch(LLMS_URL, 'x', { status });
      expect(notRequested(withLlms(result), 'llms')).toBeNull();
    },
  );

  it('names the scan limit when the budget refused the call', () => {
    const result: FetchFail = { ok: false, code: 'budget-exceeded', ms: 0 };
    expect(notRequested(withLlms(result), 'llms')).toEqual({
      why: ', because the scan reached its time or request limit first',
    });
  });

  it('is null when the deadline cut a sent request short', () => {
    const result: FetchFail = { ok: false, code: 'budget-exceeded', ms: 840 };
    expect(notRequested(withLlms(result), 'llms')).toBeNull();
  });

  it('is null when robots.txt refused a redirect hop', () => {
    const result = disallowed(`${ORIGIN}/private/llms.txt`);
    expect(notRequested(withLlms(result), 'llms')).toBeNull();
  });

  it('says robots.txt could not be fetched when it was unreachable', () => {
    const s = withLlms(disallowed(LLMS_URL));
    const snapshot = robotsUnreachable(s, failFetch('timeout'));
    expect(notRequested(snapshot, 'llms')).toEqual({
      why: ', because robots.txt could not be fetched',
    });
  });

  it('says robots.txt could not be fetched when it answered with an error status', () => {
    const s = withLlms(disallowed(LLMS_URL));
    const snapshot = robotsUnreachable(
      s,
      okFetch(`${ORIGIN}/robots.txt`, 'Unavailable', { status: 503 }),
    );
    expect(notRequested(snapshot, 'llms')).toEqual({
      why: ', because robots.txt could not be fetched',
    });
  });

  it('says the site could not be reached when robots.txt failed as the site did', () => {
    const s = withLlms(disallowed(LLMS_URL));
    const snapshot = robotsUnreachable(s, failFetch('dns'));
    expect(notRequested(snapshot, 'llms')).toEqual({
      why: ', because the site could not be reached (its domain name could not be found)',
    });
  });

  it("says robots.txt does not allow BotsideBot when it disallows the file's own URL", () => {
    expect(notRequested(withLlms(disallowed(LLMS_URL)), 'llms')).toEqual({
      why: ", because this site's robots.txt does not allow BotsideBot there",
    });
  });

  it.each(['timeout', 'network', 'dns', 'too-many-redirects'] as const)(
    'is null for a request that was sent and failed (%s)',
    (code) => {
      expect(notRequested(withLlms(failFetch(code)), 'llms')).toBeNull();
    },
  );
});
