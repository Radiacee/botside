import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { indexablePaths } from '../../lib/pages';

// What the build the web server command has just made holds: the sample routes trace the
// fixture files they read again at request time (fact V20), and the static pages are static.

const ROOT = process.cwd();
const TRACES = [
  '.next/server/app/page.js.nft.json',
  '.next/server/app/report/sample/[slug]/page.js.nft.json',
  '.next/server/app/report/sample/[slug]/[platform]/page.js.nft.json',
  '.next/server/app/developers/page.js.nft.json',
];
const FIXTURE_FILES = [
  'fixtures/sites/lumen/public/products/amber-glow-candle/index.html',
  'fixtures/sites/lumen/public/products.json',
  'fixtures/sites/northlight/public/index.html',
  'fixtures/sites/fernhill/public/product/monstera-deliciosa/index.html',
];
const DYNAMIC = ['/report', '/tools/ai-robots-txt', '/tools/product-json-ld'];

test('the sample routes trace their fixture files', () => {
  for (const trace of TRACES) {
    const { files } = JSON.parse(readFileSync(join(ROOT, trace), 'utf8')) as {
      files: string[];
    };
    for (const fixture of FIXTURE_FILES) {
      expect(
        files.some((file) => file.endsWith(fixture)),
        `${trace} lists ${fixture}`,
      ).toBe(true);
    }
  }
});

test('static pages are static and the three dynamic pages are not', async ({
  request,
}) => {
  for (const path of indexablePaths().filter((p) => !DYNAMIC.includes(p))) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['cache-control'], path).toContain('s-maxage');
  }
  for (const path of DYNAMIC) {
    const response = await request.get(path);
    expect(response.headers()['cache-control'], path).toContain('no-store');
  }
});
