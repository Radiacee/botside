import { describe, expect, it } from 'vitest';
import { CHECK_IDS } from '@/lib/ids';
import { HOSTILE } from '@/test/helpers/fix-context';
import {
  API_PATHS,
  FOOTER_NAV,
  HEADER_NAV,
  PAGES,
  SAMPLE_SLUGS,
  catalogCsvPath,
  checkPath,
  exportPath,
  indexablePaths,
  reportPath,
  safeHref,
  samplePath,
} from './pages';

describe('PAGES', () => {
  it.each(Object.entries(PAGES))(
    '%s has a short title and a description of 50 to 200 characters',
    (_id, page) => {
      expect(page.title.length).toBeLessThanOrEqual(60);
      expect(page.description.length).toBeGreaterThanOrEqual(50);
      expect(page.description.length).toBeLessThanOrEqual(200);
      expect(page.path.startsWith('/')).toBe(true);
    },
  );

  it('has a different path for every page', () => {
    const paths = Object.values(PAGES).map((page) => page.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('links the developers page from the footer, not from the header', () => {
    expect(FOOTER_NAV).toContain('developers');
    expect(HEADER_NAV).not.toContain('developers');
  });

  it('starts every API path with /api/', () => {
    for (const path of Object.values(API_PATHS)) {
      expect(path.startsWith('/api/'), path).toBe(true);
    }
  });

  it('navigates only to pages it knows', () => {
    for (const id of [...HEADER_NAV, ...FOOTER_NAV]) {
      expect(Object.hasOwn(PAGES, id), id).toBe(true);
    }
  });
});

describe('path builders', () => {
  it('builds a check path', () => {
    expect(checkPath('reach.fetch')).toBe('/checks/reach.fetch');
  });

  it('builds a sample path, with a platform only when one is given', () => {
    expect(samplePath('shopify-store')).toBe('/report/sample/shopify-store');
    expect(samplePath('shopify-store', null)).toBe(
      '/report/sample/shopify-store',
    );
    expect(samplePath('webflow-site', 'wordpress')).toBe(
      '/report/sample/webflow-site/wordpress',
    );
  });

  it('encodes the URL of a report path', () => {
    expect(reportPath('https://a.example/p?x=1&y=2')).toBe(
      '/report?url=https%3A%2F%2Fa.example%2Fp%3Fx%3D1%26y%3D2',
    );
  });

  it('adds every option of a report path in order', () => {
    const path = reportPath('https://a.example/', {
      platform: 'webflow',
      rescan: true,
      catalog: 'busy',
      summary: 'no-report',
      sort: 'title',
      hash: 'fix-sitemap',
    });
    expect(
      path.endsWith(
        '&platform=webflow&rescan=1&catalog=busy&summary=no-report&sort=title#fix-sitemap',
      ),
    ).toBe(true);
  });

  it('adds a summary notice before the hash', () => {
    expect(
      reportPath('https://a.example/', {
        summary: 'rate-limited',
        hash: 'summary',
      }).endsWith('&summary=rate-limited#summary'),
    ).toBe(true);
  });

  it('adds nothing for a null platform, notice or sort, or a false rescan', () => {
    expect(
      reportPath('https://a.example/', {
        platform: null,
        rescan: false,
        catalog: null,
        summary: null,
        sort: null,
      }),
    ).toBe('/report?url=https%3A%2F%2Fa.example%2F');
  });

  it('builds the export and catalog CSV paths', () => {
    expect(exportPath('https://a.example/')).toBe(
      '/api/export?url=https%3A%2F%2Fa.example%2F',
    );
    expect(exportPath('https://a.example/', 'nextjs')).toBe(
      '/api/export?url=https%3A%2F%2Fa.example%2F&platform=nextjs',
    );
    expect(exportPath('https://a.example/', null)).toBe(
      '/api/export?url=https%3A%2F%2Fa.example%2F',
    );
    expect(catalogCsvPath('https://a.example/')).toBe(
      '/api/catalog?url=https%3A%2F%2Fa.example%2F',
    );
  });
});

describe('indexablePaths', () => {
  it('lists 9 pages, 18 check pages and 3 sample reports, all different', () => {
    const paths = indexablePaths();
    expect(paths).toHaveLength(9 + CHECK_IDS.length + SAMPLE_SLUGS.length);
    expect(paths).toHaveLength(30);
    expect(paths).toContain('/developers');
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path.startsWith('/report?'), path).toBe(false);
      expect(path.startsWith('/api/'), path).toBe(false);
    }
    expect(paths).not.toContain(PAGES.report.path);
    expect(paths).not.toContain(PAGES.styleguide.path);
    expect(paths).toContain('/checks/reach.fetch');
    expect(paths).toContain('/report/sample/wordpress-store');
  });
});

describe('safeHref', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    HOSTILE,
    'http://127.0.0.1/',
    'https://a.example:8443/',
  ])('refuses %s', (url) => {
    expect(safeHref(url)).toBeNull();
  });

  it('refuses null', () => {
    expect(safeHref(null)).toBeNull();
  });

  it('returns the normalised URL of a public address', () => {
    expect(safeHref('https://a.example/x')).toBe('https://a.example/x');
    expect(safeHref('https://A.example/x#top')).toBe('https://a.example/x');
  });
});
