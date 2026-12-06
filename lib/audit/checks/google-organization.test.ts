import { describe, expect, it } from 'vitest';
import { extractStructuredData } from '@/lib/parse/jsonld';
import type { JsonLdNode, PageType } from '@/lib/types';
import { failFetch, makeSnapshot } from '@/test/helpers/snapshot';
import { check } from './google-organization';

const HOME = 'https://healthy.example/';
const NO_BUSINESS =
  "Botside found no Organization or LocalBusiness data on this home page that gives the business's name and web address.";

// A home page whose structured data holds these nodes.
function homeWith(...nodes: JsonLdNode[]) {
  return makeSnapshot({ pageType: 'home', page: { structured: { nodes } } });
}

function node(type: string | string[], data: Record<string, unknown>) {
  return { types: [type].flat(), data: { '@type': type, ...data } };
}

describe('google.organization', () => {
  it('is unknown when the input page could not be read', () => {
    const s = makeSnapshot({
      page: {
        result: failFetch('robots-disallowed'),
        structured: { nodes: [node('Organization', { name: 'A', url: HOME })] },
      },
    });
    expect(check.run(s)).toEqual({
      status: 'unknown',
      summary:
        'This page could not be read because robots.txt disallows it, so Botside could not check its business details.',
    });
  });

  it('is unknown when the structured data of a readable page was not extracted', () => {
    expect(check.run(makeSnapshot({ page: { structured: null } })).status).toBe(
      'unknown',
    );
  });

  it.each<PageType>(['product', 'other'])(
    'does not apply to a %s page',
    (pageType) => {
      expect(check.run(makeSnapshot({ pageType }))).toEqual({
        status: 'na',
        summary:
          'Business details are checked on the home page, and this is not the home page.',
      });
    },
  );

  it.each([
    'Organization',
    'LocalBusiness',
    'Store',
    'OnlineStore',
    'Corporation',
    // The most specific types, as Google's guidance asks for.
    'Restaurant',
    'ClothingStore',
    'Dentist',
    'ProfessionalService',
    'NGO',
  ])('passes with a %s that has a name and a url', (type) => {
    const result = check.run(
      homeWith(node(type, { name: 'Healthy Example', url: HOME })),
    );
    expect(result).toEqual({
      status: 'pass',
      summary:
        "This home page's structured data names the business, Healthy Example, and gives its web address.",
      details: [
        { label: 'Type', value: type },
        { label: 'Name', value: 'Healthy Example', status: 'pass' },
        { label: 'Web address', value: HOME, status: 'pass' },
      ],
    });
  });

  it('reads an Organization inside @graph, with values in arrays and value objects', () => {
    const structured = extractStructuredData(
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'Healthy Example', url: HOME },
          {
            '@type': 'Organization',
            name: [{ '@value': 'Healthy Example' }],
            url: { '@id': HOME },
          },
        ],
      })}</script>`,
    );
    const s = makeSnapshot({ pageType: 'home', page: { structured } });
    expect(check.run(s).status).toBe('pass');
  });

  it('reads a subtype named by its schema.org IRI', () => {
    const structured = extractStructuredData(
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'https://schema.org/Dentist',
        name: 'Healthy Example',
        url: HOME,
      })}</script>`,
    );
    const s = makeSnapshot({ pageType: 'home', page: { structured } });
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      details: [{ label: 'Type', value: 'Dentist' }, {}, {}],
    });
  });

  it('takes the first business type of an array @type', () => {
    const structured = extractStructuredData(
      `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': ['Brand', 'https://schema.org/Store', 'Organization'],
        name: 'Healthy Example',
        url: HOME,
      })}</script>`,
    );
    const s = makeSnapshot({ pageType: 'home', page: { structured } });
    expect(check.run(s)).toMatchObject({
      status: 'pass',
      details: [{ label: 'Type', value: 'Store' }, {}, {}],
    });
  });

  describe('a business nested in the node of the site or the page', () => {
    // A home page whose one JSON-LD block is `value`.
    function homeWithJsonLd(value: unknown) {
      const structured = extractStructuredData(
        `<script type="application/ld+json">${JSON.stringify(value)}</script>`,
      );
      return makeSnapshot({ pageType: 'home', page: { structured } });
    }

    it('is read as the publisher of a WebSite', () => {
      const s = homeWithJsonLd({
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Healthy Example',
        url: HOME,
        publisher: {
          '@type': 'Organization',
          name: 'Healthy Example',
          url: HOME,
        },
      });
      expect(check.run(s)).toEqual({
        status: 'pass',
        summary:
          "This home page's structured data names the business, Healthy Example, and gives its web address.",
        details: [
          { label: 'Type', value: 'Organization' },
          { label: 'Name', value: 'Healthy Example', status: 'pass' },
          { label: 'Web address', value: HOME, status: 'pass' },
        ],
      });
    });

    it.each([
      ['author', 'WebSite'],
      ['author', 'WebPage'],
      ['provider', 'WebPage'],
      ['publisher', 'WebPage'],
      ['provider', 'CollectionPage'],
    ])(
      'is read as the %s of a %s, among other values',
      (property, container) => {
        const s = homeWithJsonLd({
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': container,
              url: HOME,
              [property]: [
                { '@type': 'Person', name: 'Dana R.' },
                {
                  '@type': ['Thing', 'https://schema.org/LocalBusiness'],
                  name: 'Healthy Studio',
                  url: HOME,
                },
              ],
            },
          ],
        });
        expect(check.run(s)).toMatchObject({
          status: 'pass',
          details: [
            { label: 'Type', value: 'LocalBusiness' },
            { value: 'Healthy Studio' },
            {},
          ],
        });
      },
    );

    it('lacks what the nested node lacks', () => {
      const s = homeWithJsonLd({
        '@type': 'WebSite',
        url: HOME,
        publisher: { '@type': 'Organization', name: 'Healthy Example' },
      });
      expect(check.run(s)).toMatchObject({
        status: 'warn',
        summary:
          "This home page's Organization data lacks the business's web address (url).",
      });
    });

    it('is not read from a node other than a WebSite or WebPage, such as a brand', () => {
      const s = homeWithJsonLd({
        '@type': 'Product',
        name: 'Speckled mug',
        brand: { '@type': 'Organization', name: 'Healthy Example', url: HOME },
        publisher: {
          '@type': 'Organization',
          name: 'Healthy Example',
          url: HOME,
        },
      });
      expect(check.run(s)).toEqual({
        status: 'warn',
        summary: NO_BUSINESS,
        fixIds: ['organization-jsonld'],
      });
    });

    it('is not a Person', () => {
      const s = homeWithJsonLd({
        '@type': 'WebSite',
        url: HOME,
        publisher: { '@type': 'Person', name: 'Dana R.', url: HOME },
      });
      expect(check.run(s).status).toBe('warn');
    });
  });

  it('passes when one of several business nodes is complete', () => {
    const result = check.run(
      homeWith(
        node('Organization', { name: 'Healthy Example' }),
        node('LocalBusiness', { name: 'Healthy Studio', url: HOME }),
      ),
    );
    expect(result.status).toBe('pass');
    expect(result.summary).toContain('Healthy Studio');
  });

  it('warns when the home page has no business node', () => {
    const result = check.run(
      homeWith(node('WebSite', { name: 'Healthy Example', url: HOME })),
    );
    expect(result).toEqual({
      status: 'warn',
      summary: NO_BUSINESS,
      fixIds: ['organization-jsonld'],
    });
  });

  it('does not count a Person as the business', () => {
    expect(
      check.run(
        homeWith(node('Person', { name: 'Healthy Example', url: HOME })),
      ),
    ).toEqual({
      status: 'warn',
      summary: NO_BUSINESS,
      fixIds: ['organization-jsonld'],
    });
  });

  it('warns when the home page has no structured data at all', () => {
    expect(check.run(homeWith())).toMatchObject({
      status: 'warn',
      fixIds: ['organization-jsonld'],
    });
  });

  it('warns when the business has no web address', () => {
    expect(
      check.run(homeWith(node('Organization', { name: 'Healthy Example' }))),
    ).toEqual({
      status: 'warn',
      summary:
        "This home page's Organization data lacks the business's web address (url).",
      details: [
        { label: 'Type', value: 'Organization' },
        { label: 'Name', value: 'Healthy Example', status: 'pass' },
        { label: 'Web address', value: 'Not found', status: 'warn' },
      ],
      fixIds: ['organization-jsonld'],
    });
  });

  it('warns when the business has neither a name nor a web address', () => {
    const result = check.run(homeWith(node('Store', { name: '  ', url: [] })));
    expect(result).toMatchObject({
      status: 'warn',
      summary:
        "This home page's Store data lacks the business's name and web address (url).",
      fixIds: ['organization-jsonld'],
    });
  });

  it('takes a node reference as the web address, but not as the name', () => {
    const result = check.run(
      homeWith(
        node('Organization', { name: { '@id': '#org' }, url: { '@id': HOME } }),
      ),
    );
    expect(result).toMatchObject({
      status: 'warn',
      summary: "This home page's Organization data lacks the business's name.",
      details: [
        { label: 'Type', value: 'Organization' },
        { label: 'Name', value: 'Not found', status: 'warn' },
        { label: 'Web address', value: HOME, status: 'pass' },
      ],
    });
  });

  it('describes the business node with the fewest gaps', () => {
    const result = check.run(
      homeWith(node('Organization', {}), node('Corporation', { url: HOME })),
    );
    expect(result.summary).toBe(
      "This home page's Corporation data lacks the business's name.",
    );
  });

  it.each(['LocalBusiness', 'Restaurant'])(
    'is unknown when the business is described only in %s microdata',
    (type) => {
      const s = makeSnapshot({
        pageType: 'home',
        page: { structured: { microdataTypes: [type] } },
      });
      expect(check.run(s)).toEqual({
        status: 'unknown',
        summary:
          'This home page describes the business in microdata, which Botside does not read, so its business details could not be checked.',
      });
    },
  );

  it('warns when the microdata describes something other than a business', () => {
    const s = makeSnapshot({
      pageType: 'home',
      page: { structured: { microdataTypes: ['Person', 'WebPage'] } },
    });
    expect(check.run(s)).toMatchObject({
      status: 'warn',
      summary: NO_BUSINESS,
    });
  });

  it('lets an incomplete JSON-LD business node win over business microdata', () => {
    const s = makeSnapshot({
      pageType: 'home',
      page: {
        structured: {
          nodes: [node('Organization', { name: 'Healthy Example' })],
          microdataTypes: ['LocalBusiness'],
        },
      },
    });
    expect(check.run(s)).toEqual({
      status: 'warn',
      summary:
        "This home page's Organization data lacks the business's web address (url).",
      details: [
        { label: 'Type', value: 'Organization' },
        { label: 'Name', value: 'Healthy Example', status: 'pass' },
        { label: 'Web address', value: 'Not found', status: 'warn' },
      ],
      fixIds: ['organization-jsonld'],
    });
  });

  it('bounds the business name it quotes', () => {
    const name = `Healthy ${'Example '.repeat(40)}`;
    const { summary } = check.run(
      homeWith(node('Organization', { name, url: HOME })),
    );
    expect(summary.length).toBeLessThan(200);
    expect(summary).toContain('…');
  });
});
