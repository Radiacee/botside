import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PLATFORMS } from '../../lib/ids';
import { API_PATHS, catalogCsvPath, exportPath } from '../../lib/pages';
import { HOSTILE, HOSTILE_MARKERS } from '../helpers/fix-context';
import {
  SCANS,
  asClient,
  connectMcp,
  ensureReport,
  reportHref,
} from './support';

// The hostile fixture on every surface Botside writes scanned text to: the report page (each
// platform, its snippets and its bot view), the Markdown export, the client e-mail, the
// product data table and its CSV, the MCP tool's result, the JSON API and the summary. From
// address 131 it reads the report of `SCANS.hostile` through `ensureReport` (whoever scanned
// it first), asks once for its product data sample (hostile.example's third scan of six, see
// "End-to-end additions" in the Milestone 5 plan) and once for its summary.

const CLIENT = 131;
test.use(asClient(CLIENT));

const MARKERS: readonly string[] = HOSTILE_MARKERS;
// The store's name on the hostile page, which no e-mail of Botside's may hold.
const STORE_NAME = 'Hostile Pantry';

const REPORT = '[data-ui="report"]';
const CATALOG = '[data-ui="catalog"]';
const SUMMARY = '[data-ui="summary"]';
const SAMPLE_BUTTON = "Sample this store's product data";
// HOSTILE as the Markdown export writes it in its bot-view quote: markup and braces as
// character references, Markdown punctuation behind a backslash.
const HOSTILE_IN_MARKDOWN = String.raw`&lt;/script&gt;&lt;script&gt;alert\(1\)&lt;/script&gt;&#123;&#123; 7\*7 &#125;&#125;&#123;% raw %&#125;&lt;?php echo 1; ?&gt;"';--`;

// The product list the hostile site serves, as the store wrote it.
const PRODUCTS = (
  JSON.parse(
    readFileSync('fixtures/sites/hostile/public/products.json', 'utf8'),
  ) as { products: { handle: string; title: string }[] }
).products;

/** The title the hostile list gives `handle`. */
function titleOf(handle: string): string {
  const product = PRODUCTS.find((entry) => entry.handle === handle);
  if (product === undefined) throw new Error(`No product ${handle}.`);
  return product.title;
}

/** Records every dialog the page opens (and dismisses it); the test expects none at its end. */
function watchDialogs(page: Page): string[] {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  return dialogs;
}

/** The markers `text` holds. */
function markersIn(text: string): string[] {
  return MARKERS.filter((marker) => text.includes(marker));
}

/**
 * What would make `root` active rather than text: `script` elements, `on…` attributes,
 * `javascript:` links, and media, frames or links that load from another origin.
 */
async function activeParts(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const found: string[] = [];
    const all = [element, ...element.querySelectorAll('*')];
    for (const node of all) {
      const tag = node.tagName.toLowerCase();
      if (tag === 'script') found.push('script');
      for (const name of node.getAttributeNames()) {
        if (name.toLowerCase().startsWith('on')) found.push(`${tag}[${name}]`);
      }
      const href = node.getAttribute('href');
      if (href !== null && /^\s*javascript:/i.test(href)) {
        found.push(`${tag}[href=${href}]`);
      }
      if (['img', 'iframe', 'link', 'video', 'audio', 'source'].includes(tag)) {
        const addresses = ['src', 'href', 'poster', 'data']
          .map((name) => node.getAttribute(name))
          .filter((value): value is string => value !== null);
        for (const candidate of (node.getAttribute('srcset') ?? '').split(
          ',',
        )) {
          const address = candidate.trim().split(/\s+/)[0];
          if (address) addresses.push(address);
        }
        for (const address of addresses) {
          const origin = new URL(address, document.baseURI).origin;
          if (origin !== location.origin) found.push(`${tag} from ${origin}`);
        }
      }
    }
    return found;
  });
}

/** Opens the hostile report with the Shopify fixes; asks for its sample when it offers one. */
async function ensureSample(page: Page): Promise<void> {
  await ensureReport(page, SCANS.hostile);
  await page.goto(reportHref(SCANS.hostile, 'shopify'));
  const offer = page.locator(`${CATALOG}[data-state="offer"]`);
  if ((await offer.count()) > 0) {
    await offer.getByRole('button', { name: SAMPLE_BUTTON }).click();
    await page.waitForURL((url) => url.hash === '#product-data');
  }
  await expect(page.locator(`${CATALOG}[data-state="sample"]`)).toBeVisible();
}

/** The fields of an RFC 4180 CSV: a quoted field may hold commas and line breaks, `""` is `"`. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' && text[index + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

test('the report is inert for every platform, and so are its snippets', async ({
  page,
}) => {
  const dialogs = watchDialogs(page);
  await ensureReport(page, SCANS.hostile);
  for (const platform of PLATFORMS) {
    await page.goto(reportHref(SCANS.hostile, platform));
    const report = page.locator(REPORT);
    await expect(report).toBeVisible();
    expect(await activeParts(report), platform).toEqual([]);

    const blocks = await report
      .locator('[data-ui="code-block"]')
      .allTextContents();
    expect(blocks.length, platform).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(markersIn(block), `${platform}: ${block}`).toEqual([]);
    }

    expect(
      await report.locator('[data-ui="bot-view"]').textContent(),
      platform,
    ).toContain(HOSTILE);
  }
  expect(dialogs).toEqual([]);
});

test('the Markdown export is inert for every platform', async ({ page }) => {
  await ensureReport(page, SCANS.hostile);
  for (const platform of PLATFORMS) {
    const res = await page.request.get(exportPath(SCANS.hostile, platform));
    expect(res.status(), platform).toBe(200);
    const headers = res.headers();
    expect(headers['content-type'], platform).toMatch(/^text\/markdown(;|$)/);
    expect(headers['x-content-type-options'], platform).toBe('nosniff');
    const disposition = headers['content-disposition'];
    if (disposition !== undefined) {
      const file = /filename="?([^";]+)"?/.exec(disposition)?.[1];
      expect(file, `${platform}: ${disposition}`).toMatch(/^[A-Za-z0-9.-]+$/);
    }
    const markdown = await res.text();
    expect(markersIn(markdown), platform).toEqual([]);
    // The page's text is there, escaped: the quote of what the bot received holds it.
    expect(markdown, platform).toContain(HOSTILE_IN_MARKDOWN);
  }
});

test("the client e-mail holds none of the page's text", async ({ page }) => {
  const dialogs = watchDialogs(page);
  await ensureReport(page, SCANS.hostile);
  const body = page.locator('[data-ui="email-body"]');
  await expect(body).toHaveCount(1);
  const subject = body.locator('xpath=preceding-sibling::p[1]');
  for (const text of [await subject.textContent(), await body.textContent()]) {
    expect(text).not.toBeNull();
    expect(text).toMatch(/\S/);
    expect(markersIn(text ?? '')).toEqual([]);
    expect(text).not.toContain(STORE_NAME);
  }
  expect(await subject.textContent()).toMatch(/^Subject/);
  expect(dialogs).toEqual([]);
});

test('the product data table and its CSV are inert', async ({ page }) => {
  const dialogs = watchDialogs(page);
  await ensureSample(page);
  const sample = page.locator(`${CATALOG}[data-state="sample"]`);
  await expect(sample.locator('tbody tr')).toHaveCount(6);
  const titles = await sample
    .locator('tbody tr td:first-child > :first-child')
    .allTextContents();
  expect(titles).toContain(titleOf('formula-equals'));
  expect(titles).toContain(HOSTILE);
  expect(await activeParts(page.locator(CATALOG))).toEqual([]);
  expect(dialogs).toEqual([]);

  const res = await page.request.get(catalogCsvPath(SCANS.hostile));
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['content-type']).toMatch(/^text\/csv(;|$)/);
  expect(headers['content-disposition']).toMatch(/^attachment(;|$)/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  const text = await res.text();
  expect(text.split('\r\n').filter((line) => line !== '')).toHaveLength(7);

  const rows = parseCsv(text);
  expect(rows).toHaveLength(7);
  for (const row of rows) {
    for (const cell of row) {
      expect(cell, row.join(' | ')).not.toMatch(/^[=+\-@\t\r]/);
    }
  }
  // The handles and titles that a spreadsheet would take as formulas, behind an apostrophe.
  const guarded = rows
    .slice(1)
    .flatMap((row) => row.slice(0, 2))
    .filter((cell) => cell.startsWith("'"));
  expect(guarded.toSorted()).toEqual(
    [
      '=cmd',
      titleOf('formula-equals'),
      titleOf('formula-plus'),
      titleOf('formula-minus'),
      titleOf('formula-at'),
      // The tab and the line break fold to spaces (clip), and the tab is gone at the start.
      titleOf('=cmd').trim().replace(/\s+/g, ' '),
    ]
      .map((cell) => `'${cell}`)
      .toSorted(),
  );
  expect(
    rows
      .slice(1)
      .filter((row) => row.includes(HOSTILE))
      .map((row) => row[0]),
  ).toEqual(['hostile-title']);
});

test("tool output and the JSON API mark or escape the page's text", async ({
  page,
}) => {
  await ensureReport(page, SCANS.hostile);

  let client: Client | null = null;
  try {
    client = await connectMcp({ client: CLIENT });
    const result = await client.callTool({
      name: 'audit_site',
      arguments: { url: SCANS.hostile },
    });
    expect(result.isError).toBeFalsy();
    const text = (result as { content: { text: string }[] }).content[0].text;
    expect(markersIn(text)).toEqual([]);
    expect(markersIn(JSON.stringify(result.structuredContent))).toEqual([]);
    // Not an empty result: every check is there, each with a summary under `untrusted`, and
    // the one string in it that came from the site (its sitemap address) is under it too.
    const digest = result.structuredContent as {
      notice: string;
      checks: { id: string; untrusted: { summary: string } }[];
    };
    expect(digest.notice).toContain('"untrusted"');
    expect(digest.checks.length).toBeGreaterThan(0);
    for (const check of digest.checks) {
      expect(check.untrusted.summary, check.id).toMatch(/\S/);
    }
    expect(
      digest.checks.find((check) => check.id === 'reach.sitemap')?.untrusted
        .summary,
    ).toContain('https://hostile.example/sitemap.xml');
  } finally {
    await client?.close();
  }

  const res = await page.request.post(API_PATHS.audit, {
    data: { url: SCANS.hostile },
  });
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['content-type']).toMatch(/^application\/json(;|$)/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  const body = JSON.parse(await res.text()) as {
    ok: boolean;
    report: { botView: { excerpt: string } };
  };
  expect(body.ok).toBe(true);
  expect(body.report.botView.excerpt).toContain('{{ 7*7 }}');
});

test("the summary of a hostile report is Botside's own text", async ({
  page,
}) => {
  const dialogs = watchDialogs(page);
  await ensureReport(page, SCANS.hostile);
  const res = await page.request.post(API_PATHS.explain, {
    data: { url: SCANS.hostile },
  });
  expect(res.status()).toBe(200);
  const { summary } = (await res.json()) as { summary: { text: string } };
  expect(summary.text).toMatch(/\S/);
  expect(markersIn(summary.text)).toEqual([]);
  expect(summary.text).not.toContain(STORE_NAME);

  await page.goto(reportHref(SCANS.hostile));
  const section = page.locator(`${SUMMARY}[data-state="summary"]`);
  await expect(section).toBeVisible();
  await expect(section.locator('[data-part="text"]')).toHaveText(summary.text);
  expect(await activeParts(section)).toEqual([]);
  expect(dialogs).toEqual([]);
});
