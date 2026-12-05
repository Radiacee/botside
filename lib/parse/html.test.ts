import { describe, expect, it } from 'vitest';
import { LIMITS, THRESHOLDS } from '@/lib/config';
import {
  deeplyNestedPages,
  largeJsonLdPage,
  timed,
} from '@/test/helpers/hostile-html';
import { makePage } from '@/test/helpers/snapshot';
import { parsePage, parseRobotsDirectives } from './html';

const PAGE_URL = 'https://shop.example/products/speckled-mug';

function page(body: string, head = '', htmlAttributes = ' lang="en"'): string {
  return `<!doctype html><html${htmlAttributes}><head>${head}</head><body>${body}</body></html>`;
}

function words(count: number): string {
  return Array.from({ length: count }, (_, i) => `word${i}`).join(' ');
}

describe('parsePage', () => {
  describe('visible text', () => {
    it('leaves out scripts, styles, templates, noscript, SVG and hidden elements', () => {
      const facts = parsePage(
        page(
          [
            '<p>Visible   text',
            '  here</p>',
            '<script>var hidden = "script";</script>',
            '<style>p::after { content: "style"; }</style>',
            '<template><p>template</p></template>',
            '<noscript>Please enable JavaScript</noscript>',
            '<svg viewBox="0 0 10 10"><text>svg</text></svg>',
            '<div hidden>hidden attribute</div>',
            '<div aria-hidden="true">aria hidden</div>',
            '<div style="color: red; display : none">inline style</div>',
            '<p aria-hidden="false" style="display: block">after</p>',
          ].join('\n'),
        ),
        PAGE_URL,
      );
      expect(facts.visibleText).toBe('Visible text here after');
      expect(facts.wordCount).toBe(4);
      expect(facts.noscriptText).toBe('Please enable JavaScript');
    });

    it('keeps words apart across elements and joins them inside inline ones', () => {
      const facts = parsePage(
        page(
          '<ul><li>One</li><li>Two</li></ul><p>Hel<b>lo</b>, <a href="/w">world</a>.</p>' +
            '<div>A<br>B</div><table><tr><td>C</td><td>D</td></tr></table>',
        ),
        PAGE_URL,
      );
      expect(facts.visibleText).toBe('One Two Hello, world. A B C D');
      expect(facts.wordCount).toBe(8);
    });

    it('leaves out a title streamed into the body', () => {
      const facts = parsePage(
        page('<title>Streamed title</title><p>Body copy</p>'),
        PAGE_URL,
      );
      expect(facts.visibleText).toBe('Body copy');
      expect(facts.title).toBe('Streamed title');
    });

    it('collects the text of every noscript element', () => {
      const facts = parsePage(
        page(
          '<noscript>Enable JavaScript</noscript><p>Shop</p>' +
            '<noscript><p>to see <b>prices</b></p><style>p{}</style><span hidden>secret</span></noscript>',
        ),
        PAGE_URL,
      );
      expect(facts.noscriptText).toBe('Enable JavaScript to see prices');
      expect(facts.visibleText).toBe('Shop');
    });

    it('reads an empty page as no text', () => {
      const facts = parsePage(page(''), PAGE_URL);
      expect(facts.visibleText).toBe('');
      expect(facts.wordCount).toBe(0);
      expect(facts.noscriptText).toBe('');
    });
  });

  describe('word count', () => {
    it('counts each kanji and kana of Japanese text as a word', () => {
      // 東京は日本の首都です (10) and 人口は約千四百万人です (11); 。 is not a word.
      const facts = parsePage(
        page('<p>東京は日本の首都です。人口は約千四百万人です。</p>'),
        PAGE_URL,
      );
      expect(facts.wordCount).toBe(21);
    });

    it('counts each character of Chinese text as a word', () => {
      // 北京是中国的首都 (8) and 这座城市有三千年的历史 (11).
      const facts = parsePage(
        page('<p>北京是中国的首都。这座城市有三千年的历史。</p>'),
        PAGE_URL,
      );
      expect(facts.wordCount).toBe(19);
    });

    it('counts a run of Latin letters or digits inside Japanese text once', () => {
      // Botside, は, 2026 and 年に公開されました (9).
      const facts = parsePage(
        page('<p>Botsideは2026年に公開されました。</p>'),
        PAGE_URL,
      );
      expect(facts.wordCount).toBe(12);
    });

    it('still counts other text by whitespace-separated tokens', () => {
      const facts = parsePage(
        page('<p>Home | Shop — e-mail us at https://shop.example/contact</p>'),
        PAGE_URL,
      );
      expect(facts.wordCount).toBe(8);
    });

    it('reads the default page of the test helpers as its 400 words', () => {
      const healthy = makePage();
      const facts = parsePage(healthy.html ?? '', healthy.url);
      expect(facts.wordCount).toBe(400);
      expect(facts).toEqual(healthy.facts);
    });
  });

  describe('app shell', () => {
    it('detects an empty root with a noscript message', () => {
      const facts = parsePage(
        '<html><head><title>App</title></head><body><div id="root"></div>' +
          '<noscript>Enable JavaScript</noscript></body></html>',
        PAGE_URL,
      );
      expect(facts.appShell).toEqual({ detected: true, root: '#root' });
    });

    it('does not call a populated root a shell', () => {
      const facts = parsePage(
        page(`<div id="__next"><main><p>${words(300)}</p></main></div>`),
        PAGE_URL,
      );
      expect(facts.wordCount).toBe(300);
      expect(facts.appShell).toEqual({ detected: false, root: '#__next' });
    });

    it.each(['root', 'app', '__next', '__nuxt', 'svelte'])(
      'recognises #%s as an app root',
      (id) => {
        const facts = parsePage(page(`<div id="${id}"></div>`), PAGE_URL);
        expect(facts.appShell).toEqual({ detected: true, root: `#${id}` });
      },
    );

    it('detects a shell only below the word threshold', () => {
      const shell = (count: number) =>
        parsePage(page(`<div id="app"><p>${words(count)}</p></div>`), PAGE_URL)
          .appShell.detected;
      expect(shell(THRESHOLDS.shellMaxWords - 1)).toBe(true);
      expect(shell(THRESHOLDS.shellMaxWords)).toBe(false);
    });

    it('needs a root element', () => {
      const facts = parsePage(page('<p>A short page.</p>'), PAGE_URL);
      expect(facts.appShell).toEqual({ detected: false, root: null });
    });
  });

  describe('metadata', () => {
    const METADATA = [
      '<title>Speckled Mug</title>',
      '<meta name="description" content="A speckled stoneware mug.">',
      '<meta property="og:title" content="Speckled Mug">',
      '<meta property="og:image" content="https://shop.example/mug.jpg">',
    ].join('');

    it('reads metadata in the head', () => {
      const facts = parsePage(
        page('<h1>Speckled Mug</h1>', METADATA),
        PAGE_URL,
      );
      expect(facts.title).toBe('Speckled Mug');
      expect(facts.metaDescription).toBe('A speckled stoneware mug.');
      expect(facts.og).toEqual({
        'og:title': 'Speckled Mug',
        'og:image': 'https://shop.example/mug.jpg',
      });
      expect(facts.metaInBody).toEqual([]);
    });

    it('reads metadata found only in the body and lists it', () => {
      const facts = parsePage(
        page(`<div hidden>${METADATA}</div><h1>Speckled Mug</h1>`),
        PAGE_URL,
      );
      expect(facts.title).toBe('Speckled Mug');
      expect(facts.metaDescription).toBe('A speckled stoneware mug.');
      expect(facts.og).toEqual({
        'og:title': 'Speckled Mug',
        'og:image': 'https://shop.example/mug.jpg',
      });
      expect(facts.metaInBody).toEqual([
        'title',
        'description',
        'og:title',
        'og:image',
      ]);
      expect(facts.visibleText).toBe('Speckled Mug');
    });

    it('prefers the head and lists only what the body alone holds', () => {
      const facts = parsePage(
        page(
          '<title>Body title</title><meta name="description" content="Body description">' +
            '<meta property="og:title" content="Body OG title">' +
            '<meta property="og:description" content="Body OG description">',
          '<title>Head title</title><meta property="og:title" content="Head OG title">',
        ),
        PAGE_URL,
      );
      expect(facts.title).toBe('Head title');
      expect(facts.metaDescription).toBe('Body description');
      expect(facts.og).toEqual({
        'og:title': 'Head OG title',
        'og:description': 'Body OG description',
      });
      expect(facts.metaInBody).toEqual(['description', 'og:description']);
    });

    it('keeps the first og: value of each key and ignores other prefixes', () => {
      const facts = parsePage(
        page(
          '',
          [
            '<meta property="og:image" content="https://shop.example/a.jpg">',
            '<meta property="og:image" content="https://shop.example/b.jpg">',
            '<meta property="OG:Type" content=" product ">',
            '<meta property="og:description" content="  ">',
            '<meta property="product:price:amount" content="18.00">',
            '<meta name="twitter:card" content="summary">',
            '<meta property="twitter:title" content="Speckled Mug">',
          ].join(''),
        ),
        PAGE_URL,
      );
      expect(facts.og).toEqual({
        'og:image': 'https://shop.example/a.jpg',
        'og:type': 'product',
      });
    });

    it.each([
      ['an image', '<img src="/pixel.gif" alt="">'],
      ['text', 'Stray text'],
    ])('ends the head at %s, as an HTML parser does', (_, breaker) => {
      const facts = parsePage(
        page(
          '',
          `<title>Speckled Mug</title>${breaker}<meta name="description" content="Late">`,
        ),
        PAGE_URL,
      );
      expect(facts.title).toBe('Speckled Mug');
      expect(facts.metaDescription).toBe('Late');
      expect(facts.metaInBody).toEqual(['description']);
    });

    it('keeps the head open across a noscript fallback', () => {
      const facts = parsePage(
        page(
          '',
          '<noscript><img src="/pixel.gif" alt=""></noscript>' +
            '<meta name="description" content="Description">',
        ),
        PAGE_URL,
      );
      expect(facts.metaDescription).toBe('Description');
      expect(facts.metaInBody).toEqual([]);
    });

    it('reads past a byte order mark before the document', () => {
      const facts = parsePage(`\uFEFF${page('', METADATA)}`, PAGE_URL);
      expect(facts.title).toBe('Speckled Mug');
      expect(facts.metaInBody).toEqual([]);
    });

    it('does not take the title of an SVG image for the page title', () => {
      const facts = parsePage(
        page('<svg><title>Cart</title></svg><p>Shop</p>'),
        PAGE_URL,
      );
      expect(facts.title).toBeNull();
      expect(facts.metaInBody).toEqual([]);
    });

    it('resolves the canonical URL against the page URL', () => {
      const facts = parsePage(
        page(
          '',
          '<link rel="CANONICAL" href="/products/speckled-mug?variant=2">',
        ),
        `${PAGE_URL}?utm_source=news`,
      );
      expect(facts.canonical).toBe(
        'https://shop.example/products/speckled-mug?variant=2',
      );
    });

    it('drops line breaks inside a canonical URL, as URL parsing does', () => {
      const facts = parsePage(
        page('', '<link rel="canonical" href="/products/\nspeckled-\tmug">'),
        PAGE_URL,
      );
      expect(facts.canonical).toBe(
        'https://shop.example/products/speckled-mug',
      );
    });

    it('resolves URLs against a base element', () => {
      const facts = parsePage(
        page(
          '<a href="mugs">Mugs</a>',
          '<base href="https://shop.example/en/"><link rel="canonical" href="speckled-mug">',
        ),
        PAGE_URL,
      );
      expect(facts.canonical).toBe('https://shop.example/en/speckled-mug');
      expect(facts.links).toEqual([
        { href: 'https://shop.example/en/mugs', text: 'Mugs' },
      ]);
    });

    it('reads lang from the html element', () => {
      expect(parsePage(page('', '', ' lang="en-GB"'), PAGE_URL).lang).toBe(
        'en-GB',
      );
      expect(parsePage(page('', '', ''), PAGE_URL).lang).toBeNull();
    });

    it('merges robots, googlebot and bingbot meta tags from head and body', () => {
      const facts = parsePage(
        page(
          '<div hidden><meta name="robots" content="noimageindex"></div>',
          [
            '<meta name="robots" content="NOINDEX, follow">',
            '<meta name="googlebot" content="noindex, nosnippet">',
            '<meta name="BingBot" content="max-snippet:0">',
            '<meta name="otherbot" content="noarchive">',
          ].join(''),
        ),
        PAGE_URL,
      );
      expect(facts.robotsDirectives).toEqual([
        'noindex',
        'follow',
        'nosnippet',
        'max-snippet:0',
        'noimageindex',
      ]);
    });

    it('reads the generator, the html attributes and the body classes', () => {
      const facts = parsePage(
        '<!doctype html><html lang="en" data-wf-site="site1" data-wf-page="page1"><head>' +
          '<meta name="generator" content="WordPress 6.6">' +
          '<meta name="generator" content="WooCommerce 9.3"></head>' +
          '<body class=" single-product  woocommerce "><p>Monstera</p></body></html>',
        PAGE_URL,
      );
      expect(facts.generator).toBe('WordPress 6.6, WooCommerce 9.3');
      expect(facts.htmlAttrs).toEqual({
        lang: 'en',
        'data-wf-site': 'site1',
        'data-wf-page': 'page1',
      });
      expect(facts.bodyClasses).toEqual(['single-product', 'woocommerce']);
    });

    it('reports missing metadata as empty', () => {
      const facts = parsePage('<p>Just text.</p>', PAGE_URL);
      expect(facts.title).toBeNull();
      expect(facts.metaDescription).toBeNull();
      expect(facts.og).toEqual({});
      expect(facts.metaInBody).toEqual([]);
      expect(facts.canonical).toBeNull();
      expect(facts.lang).toBeNull();
      expect(facts.robotsDirectives).toEqual([]);
      expect(facts.generator).toBeNull();
      expect(facts.htmlAttrs).toEqual({});
      expect(facts.bodyClasses).toEqual([]);
    });
  });

  describe('structure', () => {
    it('lists h1 texts and counts headings and landmarks', () => {
      const facts = parsePage(
        page(
          [
            '<header><nav><a href="/">Home</a></nav></header>',
            '<div role="main"><h1>  Speckled\n Mug </h1><h2>Details</h2></div>',
            '<main><h1>Second <span>heading</span></h1><h3>Notes</h3></main>',
            '<nav></nav><footer>Footer</footer>',
            '<div hidden><h1>Hidden</h1><main></main><nav></nav></div>',
          ].join(''),
        ),
        PAGE_URL,
      );
      expect(facts.h1).toEqual(['Speckled Mug', 'Second heading']);
      expect(facts.headingCount).toBe(4);
      expect(facts.landmarks).toEqual({
        main: 2,
        nav: 2,
        header: 1,
        footer: 1,
      });
    });

    it('counts images with an alt attribute, even an empty one', () => {
      const facts = parsePage(
        page(
          '<img src="a.jpg" alt="A mug"><img src="b.jpg" alt=""><img src="c.jpg">' +
            '<noscript><img src="d.jpg"></noscript><img src="e.gif" style="display:none">',
        ),
        PAGE_URL,
      );
      expect(facts.images).toEqual({ total: 3, withAlt: 2 });
    });

    it('counts form controls and the labelled ones', () => {
      const facts = parsePage(
        page(
          [
            '<label for="email">Email</label><input id="email" type="email">',
            '<label>Name <input type="text"></label>',
            '<input type="search" aria-label="Search">',
            '<span id="qty">Quantity</span><input type="number" aria-labelledby="qty">',
            '<input id="phone" type="tel"><label for="phone">Phone</label>',
            '<select name="size"><option>S</option></select>',
            '<textarea name="note"></textarea>',
            '<input>',
            '<input type="hidden"><input type="submit"><input type="BUTTON">',
            '<input type="image"><input type="reset">',
            '<div hidden><input type="text"></div>',
          ].join(''),
        ),
        PAGE_URL,
      );
      expect(facts.formControls).toEqual({ total: 8, labelled: 5 });
    });
  });

  describe('links and scripts', () => {
    it('lists links as absolute URLs and skips script, mail and phone links', () => {
      const facts = parsePage(
        page(
          [
            '<a href="/cart">Cart</a>',
            '<a href="https://other.example/b">Other <b>shop</b></a>',
            '<a href=" ?page=2 ">Next</a>',
            '<a href="javascript:void(0)">Script</a>',
            '<a href="mailto:hello@shop.example">Mail</a>',
            '<a href="tel:+100">Call</a>',
            '<a>No href</a>',
            '<noscript><a href="/no-js">Plain</a></noscript>',
            '<div hidden><a href="/policies/refund-policy">Refunds</a></div>',
          ].join(''),
        ),
        PAGE_URL,
      );
      expect(facts.links).toEqual([
        { href: 'https://shop.example/cart', text: 'Cart' },
        { href: 'https://other.example/b', text: 'Other shop' },
        {
          href: 'https://shop.example/products/speckled-mug?page=2',
          text: 'Next',
        },
        { href: 'https://shop.example/no-js', text: 'Plain' },
        {
          href: 'https://shop.example/policies/refund-policy',
          text: 'Refunds',
        },
      ]);
    });

    it('keeps the first 250 and the last 250 of more than 500 links', () => {
      const links = Array.from(
        { length: 600 },
        (_, i) => `<a href="/p/${i}">P${i}</a>`,
      ).join('');
      const facts = parsePage(
        page(`<a href="javascript:void(0)">Menu</a>${links}`),
        PAGE_URL,
      );
      const kept = [
        ...Array.from({ length: 250 }, (_, i) => i),
        ...Array.from({ length: 250 }, (_, i) => 350 + i),
      ];
      expect(facts.links.map((link) => link.text)).toEqual(
        kept.map((i) => `P${i}`),
      );
      expect(facts.links[499]).toEqual({
        href: 'https://shop.example/p/599',
        text: 'P599',
      });
    });

    it('keeps the footer links of a page with 2,000 links', () => {
      const link = (path: string, text: string) =>
        `<a href="${path}">${text}</a>`;
      const menu = Array.from({ length: 300 }, (_, i) =>
        link(`/collections/c${i}`, `Collection ${i}`),
      ).join('');
      const products = Array.from({ length: 1_350 }, (_, i) =>
        link(`/products/p${i}`, `Product ${i}`),
      ).join('');
      const footer = [
        link('/policies/shipping-policy', 'Shipping policy'),
        link('/policies/refund-policy', 'Refund policy'),
        link('/pages/contact', 'Contact'),
        ...Array.from({ length: 46 }, (_, i) => link(`/pages/p${i}`, `P${i}`)),
      ].join('');
      // The product area links the shipping policy too, and a drawer after the footer
      // repeats the menu.
      const html = page(
        `<header>${menu}</header>` +
          `<main>${link('/policies/shipping-policy', 'Shipping')}${products}</main>` +
          `<footer>${footer}</footer><nav>${menu}</nav>`,
      );
      expect(html.match(/<a /g)).toHaveLength(2_000);

      const links = parsePage(html, PAGE_URL).links;
      const paths = links.map((kept) => new URL(kept.href).pathname);
      expect(new Set(paths).size).toBe(500);
      expect(paths).toEqual([
        ...Array.from({ length: 250 }, (_, i) => `/collections/c${i}`),
        ...Array.from({ length: 151 }, (_, i) => `/products/p${1_199 + i}`),
        '/policies/shipping-policy',
        '/policies/refund-policy',
        '/pages/contact',
        ...Array.from({ length: 46 }, (_, i) => `/pages/p${i}`),
        ...Array.from({ length: 50 }, (_, i) => `/collections/c${250 + i}`),
      ]);
      expect(links[401]).toEqual({
        href: 'https://shop.example/policies/shipping-policy',
        text: 'Shipping policy',
      });
    });

    it('lists each link once, with the text of its first occurrence', () => {
      const facts = parsePage(
        page(
          '<a href="/a">A</a><a href="https://shop.example/a">A again</a>' +
            '<a href="/b">B</a><a href="/a#top">Top</a>',
        ),
        PAGE_URL,
      );
      expect(facts.links).toEqual([
        { href: 'https://shop.example/a', text: 'A' },
        { href: 'https://shop.example/b', text: 'B' },
        { href: 'https://shop.example/a#top', text: 'Top' },
      ]);
    });

    it('lists script sources as absolute URLs, at most 200', () => {
      const facts = parsePage(
        page(
          '<script src="/body.js"></script><script>inline()</script>',
          '<script src="https://cdn.shop.example/app.js" async></script>' +
            '<script src="data:text/javascript,1"></script><script src=""></script>',
        ),
        PAGE_URL,
      );
      expect(facts.scripts).toEqual([
        'https://cdn.shop.example/app.js',
        'https://shop.example/body.js',
      ]);

      const many = Array.from(
        { length: 250 },
        (_, i) => `<script src="/js/s${i}.js"></script>`,
      ).join('');
      const capped = parsePage(page('', many), PAGE_URL).scripts;
      expect(capped).toHaveLength(200);
      expect(capped[199]).toBe('https://shop.example/js/s199.js');
    });
  });

  describe('robustness', () => {
    it.each([
      '',
      '<',
      '<<<>>>',
      '<div',
      '</',
      '<!--',
      '<script>',
      '<a href="',
      '<title>',
      '<svg><title>x',
      '<html><html><body><body><head>',
      '\u0000\uFFFF<\uD800>&#xD800;&bogus;',
    ])('never throws on %j', (html) => {
      expect(() => parsePage(html, PAGE_URL)).not.toThrow();
    });

    it('resolves only absolute URLs when the page URL is invalid', () => {
      const facts = parsePage(
        page(
          '<a href="/a">A</a><a href="https://other.example/">B</a>',
          '<link rel="canonical" href="/c">',
        ),
        'not a url',
      );
      expect(facts.links).toEqual([
        { href: 'https://other.example/', text: 'B' },
      ]);
      expect(facts.canonical).toBeNull();
    });

    it('reads a 1 MB minified page with deep nesting in full', () => {
      const cards = Array.from(
        { length: 8_000 },
        (_, i) =>
          `<li><a href="/products/p${i}"><img src="/img/p${i}.jpg" alt="Product ${i}">` +
          `Product ${i}</a><span>$${i}.00</span><button>Add to cart</button></li>`,
      ).join('');
      const scripts = Array.from(
        { length: 250 },
        (_, i) => `<script src="/js/s${i}.js"></script>`,
      ).join('');
      const wrapped =
        '<div class="wrap">'.repeat(2_000) +
        '<p>Deep inside</p>' +
        '</div>'.repeat(2_000);
      const html = page(
        `<h1>Catalog</h1>${wrapped}<ul>${cards}</ul><footer>The end.</footer>`,
        `<title>Catalog</title>${scripts}`,
      );
      expect(html.length).toBeGreaterThan(1_000_000);

      const facts = parsePage(html, 'https://shop.example/collections/all');
      expect(facts.title).toBe('Catalog');
      expect(facts.h1).toEqual(['Catalog']);
      expect(facts.images).toEqual({ total: 8_000, withAlt: 8_000 });
      expect(facts.links).toHaveLength(500);
      expect(facts.scripts).toHaveLength(200);
      expect(facts.visibleText).toContain('Deep inside');
      expect(facts.visibleText.endsWith('The end.')).toBe(true);
    });
  });

  describe('on hostile input', () => {
    it.each(deeplyNestedPages())(
      'reads 2 MB of $name in under 2 s',
      ({ html }) => {
        const { result: facts, ms } = timed(() => parsePage(html, PAGE_URL));
        expect(ms).toBeLessThan(2_000);
        expect(facts.title).toBe('Hostile page');
        expect(facts.lang).toBe('en');
        expect(facts.wordCount).toBeGreaterThan(0);
      },
    );

    it('reads a page with a 1 MB JSON-LD block in under 2 s', () => {
      const { html, products } = largeJsonLdPage();
      const { result: facts, ms } = timed(() => parsePage(html, PAGE_URL));
      expect(ms).toBeLessThan(2_000);
      expect(facts.h1).toEqual([`Product ${products - 1}`]);
      expect(facts.visibleText).toBe(`Product ${products - 1}`);
    });

    it.each([
      ['Japanese prose', '東京は日本の首都です。', 10],
      ['ideographs between punctuation', '日。', 1],
    ])('counts 2 MB of %s in under 2 s', (_, unit, wordsPerUnit) => {
      const repeats = Math.ceil(LIMITS.maxHtmlBytes / unit.length);
      const html = page(`<p>${unit.repeat(repeats)}</p>`);
      const { result: facts, ms } = timed(() => parsePage(html, PAGE_URL));
      expect(ms).toBeLessThan(2_000);
      expect(facts.wordCount).toBe(wordsPerUnit * repeats);
    });

    it('reads 2 MB of distinct links in under 2 s', () => {
      const count = Math.ceil(
        LIMITS.maxHtmlBytes / '<a href=/p/100000>x</a>'.length,
      );
      const links = Array.from(
        { length: count },
        (_, i) => `<a href=/p/${i}>x</a>`,
      );
      const { result: facts, ms } = timed(() =>
        parsePage(page(links.join('')), PAGE_URL),
      );
      expect(ms).toBeLessThan(2_000);
      expect(facts.links).toHaveLength(500);
      expect(facts.links[499].href).toBe(`https://shop.example/p/${count - 1}`);
    });
  });
});

describe('parseRobotsDirectives', () => {
  it.each<[string, string[]]>([
    ['noindex, nofollow', ['noindex', 'nofollow']],
    ['googlebot: noindex', ['noindex']],
    ['otherbot: noindex', []],
    ['max-snippet:0', ['max-snippet:0']],
    ['googlebot: noindex, nofollow', ['noindex', 'nofollow']],
    ['otherbot: noindex, nofollow, bingbot: noarchive', ['noarchive']],
    [
      'NOINDEX, Max-Snippet : 0, max-image-preview:large',
      ['noindex', 'max-snippet:0', 'max-image-preview:large'],
    ],
    [
      'googlebot: max-snippet: 20, unavailable_after: 2026-12-31',
      ['max-snippet:20', 'unavailable_after:2026-12-31'],
    ],
    ['noindex nofollow', ['noindex', 'nofollow']],
    ['noindex, noindex, NoIndex', ['noindex']],
    ['', []],
    [' , ,', []],
  ])('reads %j', (value, expected) => {
    expect(parseRobotsDirectives(value)).toEqual(expected);
  });
});
