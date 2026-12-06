import { LIMITS } from '@/lib/config';

const HEAD =
  '<!doctype html><html lang="en"><head><title>Hostile page</title></head><body>';

/** Runs `run` and reports how long it took, in milliseconds. */
export function timed<T>(run: () => T): { result: T; ms: number } {
  const start = performance.now();
  const result = run();
  return { result, ms: performance.now() - start };
}

function filled(unit: string, bytes: number): string {
  return HEAD + unit.repeat(Math.ceil((bytes - HEAD.length) / unit.length));
}

/**
 * Pages built to make an HTML parser slow, each about `bytes` long (by default the most
 * HTML a page fetch returns): nesting left open, nesting closed again, tag soup whose
 * unclosed elements keep nesting, and elements that htmlparser2 reads as raw text up to
 * an end tag that never closes them (it picks the raw-text end tag from the first two
 * letters of a name, so <tmp> runs to </xmp> and <xitle> to </title>).
 */
export function deeplyNestedPages(
  bytes: number = LIMITS.maxHtmlBytes,
): { name: string; html: string }[] {
  const levels = Math.ceil((bytes - HEAD.length) / '<div>level </div>'.length);
  const around = `${'<div>'.repeat(9_500)}<xitle>${'</div>'.repeat(9_500)}</title>`;
  return [
    {
      name: 'nested <div> without end tags',
      html: filled('<div>level ', bytes),
    },
    {
      name: 'nested <div> with end tags',
      html: HEAD + '<div>level '.repeat(levels) + '</div>'.repeat(levels),
    },
    {
      name: 'unclosed <p>, <li> and <table> soup',
      html: filled('<p>para<li>item<table><tr><td>cell ', bytes),
    },
    {
      name: '<tmp> elements that only </xmp> ends',
      html: filled('<tmp></tmp></xmp>', bytes),
    },
    {
      name: 'nested <div> around an <xitle>, then stray end tags',
      html:
        HEAD +
        around +
        '</a>'.repeat(Math.floor((bytes - HEAD.length - around.length) / 4)),
    },
  ];
}

/**
 * A page with one JSON-LD block of about `bytes`: a graph of Product nodes. `url` is the
 * page of the last product, so finding it means reading the whole graph.
 */
export function largeJsonLdPage(bytes = 1024 * 1024): {
  html: string;
  url: string;
  products: number;
} {
  const product = (i: number) => ({
    '@type': 'Product',
    '@id': `https://shop.example/products/p${i}#product`,
    name: `Product ${i}`,
    description: 'A stoneware mug with a speckled glaze, fired twice.',
    offers: { '@type': 'Offer', price: '18.00', priceCurrency: 'EUR' },
  });
  const count = Math.ceil(bytes / (JSON.stringify(product(0)).length + 1));
  const json = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': Array.from({ length: count }, (_, i) => product(i)),
  });
  return {
    html: `${HEAD}<script type="application/ld+json">${json}</script><h1>Product ${count - 1}</h1></body></html>`,
    url: `https://shop.example/products/p${count - 1}`,
    products: count,
  };
}
