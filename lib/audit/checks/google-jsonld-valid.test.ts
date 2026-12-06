import { describe, expect, it } from 'vitest';
import { extractStructuredData } from '@/lib/parse/jsonld';
import type { StructuredData } from '@/lib/types';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './google-jsonld-valid';

const SAMPLE_URL = 'https://healthy.example/products/mug';
const PRODUCT =
  '{"@context":"https://schema.org","@type":"Product","name":"Mug"}';
const CRUMBS = '{"@context":"https://schema.org","@type":"BreadcrumbList"}';
const GRAPH =
  '{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Healthy"},{"@type":"WebSite","name":"Healthy"}]}';
const BROKEN = '{"@type": "Product", "name": "Mug",}';

// The structured data of a page holding these JSON-LD blocks, read by the real parser.
function jsonLd(...blocks: string[]): StructuredData {
  return extractStructuredData(
    blocks
      .map((block) => `<script type="application/ld+json">${block}</script>`)
      .join('\n'),
  );
}

// The parser's message for a block that does not parse.
function parseError(block: string): string {
  return jsonLd(block).blocks[0].error ?? '';
}

describe('google.jsonld-valid', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      page: { result: failFetch('timeout'), structured: jsonLd(BROKEN) },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'This page could not be read because it timed out, so Botside could not check its structured data.',
    });
  });

  it('is unknown when the structured data of a readable page was not extracted', () => {
    expect(check.run(makeSnapshot({ page: { structured: null } })).status).toBe(
      'unknown',
    );
  });

  it('fails when a block does not parse, giving its number and the parser message', () => {
    const s = makeSnapshot({
      page: { structured: jsonLd(PRODUCT, BROKEN, CRUMBS) },
    });
    expect(check.run(s)).toEqual({
      status: 'fail',
      summary:
        '1 of the 3 structured-data blocks on this page does not parse, so tools that read structured data, such as Google, ignore it.',
      details: [
        {
          label: 'Block 2 on this page',
          value: parseError(BROKEN),
          status: 'fail',
        },
      ],
    });
  });

  it('fails when every block on the page is broken', () => {
    const result = check.run(
      makeSnapshot({ page: { structured: jsonLd(BROKEN, '{') } }),
    );
    expect(result.status).toBe('fail');
    expect(result.summary).toBe(
      'None of the 2 structured-data blocks on this page parses, so tools that read structured data, such as Google, ignore them.',
    );
    expect(result.details?.map((d) => d.label)).toEqual([
      'Block 1 on this page',
      'Block 2 on this page',
    ]);
  });

  it('fails when some of the blocks are broken', () => {
    expect(
      check.run(
        makeSnapshot({ page: { structured: jsonLd(BROKEN, PRODUCT, '{') } }),
      ).summary,
    ).toBe(
      '2 of the 3 structured-data blocks on this page do not parse, so tools that read structured data, such as Google, ignore them.',
    );
  });

  it('fails when the only block is broken', () => {
    expect(
      check.run(makeSnapshot({ page: { structured: jsonLd(BROKEN) } })).summary,
    ).toBe(
      'The structured-data block on this page does not parse, so tools that read structured data, such as Google, ignore it.',
    );
  });

  it('fails when a block on the sampled product page does not parse', () => {
    const s = makeSnapshot({
      siteType: 'store',
      page: { structured: jsonLd(GRAPH) },
      productPage: { url: SAMPLE_URL, structured: jsonLd(BROKEN, PRODUCT) },
    });
    expect(check.run(s)).toEqual({
      status: 'fail',
      summary:
        '1 of the 3 structured-data blocks on this page and the sampled product page does not parse, so tools that read structured data, such as Google, ignore it.',
      details: [
        {
          label: 'Block 1 on the sampled product page',
          value: parseError(BROKEN),
          status: 'fail',
        },
      ],
    });
  });

  it('lists at most 10 broken blocks in the details', () => {
    const s = makeSnapshot({
      page: { structured: jsonLd(...Array<string>(12).fill(BROKEN)) },
    });
    const result = check.run(s);
    expect(result.summary).toMatch(
      /^None of the 12 structured-data blocks on this page parses/,
    );
    expect(result.details).toHaveLength(10);
  });

  it('passes when every block parses, listing the types', () => {
    const s = makeSnapshot({ page: { structured: jsonLd(PRODUCT, GRAPH) } });
    expect(check.run(s)).toEqual({
      status: 'pass',
      summary:
        'Both structured-data blocks on this page parse and describe Product, Organization and WebSite.',
      details: [
        {
          label: 'This page',
          value: '2 blocks: Product, Organization and WebSite',
        },
      ],
    });
  });

  it('passes with three or more blocks', () => {
    const s = makeSnapshot({
      page: { structured: jsonLd(PRODUCT, CRUMBS, GRAPH) },
    });
    expect(check.run(s).summary).toBe(
      'All 3 structured-data blocks on this page parse and describe Product, BreadcrumbList, Organization and WebSite.',
    );
  });

  it('passes on the sampled product page when the input page has no blocks', () => {
    const s = makeSnapshot({
      siteType: 'store',
      productPage: { url: SAMPLE_URL, structured: jsonLd(PRODUCT) },
    });
    expect(check.run(s)).toEqual({
      status: 'pass',
      summary:
        'The structured-data block on the sampled product page parses and describes Product.',
      details: [
        { label: 'This page', value: 'No JSON-LD' },
        { label: 'Sampled product page', value: '1 block: Product' },
      ],
    });
  });

  it('passes when a valid block declares no type', () => {
    const s = makeSnapshot({
      page: { structured: jsonLd('{"@context":"https://schema.org"}') },
    });
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      summary:
        'The structured-data block on this page parses and declares no schema.org type.',
    });
  });

  it('bounds the types it lists and the length of each', () => {
    const types = Array.from({ length: 12 }, (_, i) => `Type${i}`);
    const long = `Very${'Long'.repeat(50)}`;
    const s = makeSnapshot({
      page: {
        structured: jsonLd(JSON.stringify({ '@type': [long, ...types] })),
      },
    });
    const { summary } = check.run(s);
    expect(summary).toContain('and 5 more.');
    expect(summary).not.toContain(long);
    expect(summary.length).toBeLessThan(300);
  });

  it('ignores a sampled product page that could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      page: { structured: jsonLd(PRODUCT) },
      productPage: {
        url: SAMPLE_URL,
        result: failFetch('timeout'),
        structured: jsonLd(BROKEN),
      },
    });
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      summary:
        'The structured-data block on this page parses and describes Product.',
      details: [{ label: 'This page', value: '1 block: Product' }],
    });
  });

  it('is info when there are no blocks', () => {
    expect(check.run(makeSnapshot())).toEqual({
      status: 'info',
      summary: 'This page has no JSON-LD structured data.',
    });
  });

  it('notes the microdata types when there are no blocks', () => {
    const s = makeSnapshot({
      page: { structured: { microdataTypes: ['Product', 'Offer'] } },
    });
    expect(check.run(s)).toEqual({
      status: 'info',
      summary:
        'This page has no JSON-LD structured data; Botside found microdata for Product and Offer instead.',
    });
  });

  it('is info when neither the page nor the sampled product page has blocks', () => {
    const s = makeSnapshot({
      siteType: 'store',
      productPage: {
        url: SAMPLE_URL,
        structured: { microdataTypes: ['Product'] },
      },
    });
    expect(check.run(s)).toEqual({
      status: 'info',
      summary:
        'Neither this page nor the sampled product page has JSON-LD structured data; Botside found microdata for Product instead.',
    });
  });
});
