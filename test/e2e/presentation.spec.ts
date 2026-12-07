import { expect, test, type Page } from '@playwright/test';
import {
  SCANS,
  SLOW,
  asClient,
  ensureReport,
  reportHref,
  submitScan,
} from './support';

// Focus, motion and print on the pages themselves (spec §13): the style guide proves them on
// the parts, this file on the pages a visitor sees. It scans one URL, `SLOW('motion')`, and
// reads the lumen report through `ensureReport` (see "End-to-end additions" in the
// Milestone 5 plan).

test.use(asClient(151));

/** What the keyboard focus is on after a Tab, read in the page. */
type Stop = {
  repeat: boolean;
  body: boolean;
  ui: string | null;
  html: string;
  focusVisible: boolean;
  outlineStyle: string;
  outlineWidth: number;
  inViewport: boolean;
};

/** Presses Tab until the focus leaves the page or comes back round; returns every stop. */
async function tabThrough(page: Page): Promise<Stop[]> {
  await page.evaluate(() => {
    (window as unknown as { __seen: Set<Element> }).__seen = new Set();
  });
  const stops: Stop[] = [];
  for (let presses = 0; presses < 200; presses += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate((): Stop => {
      const seen = (window as unknown as { __seen: Set<Element> }).__seen;
      const element = document.activeElement ?? document.body;
      const repeat = seen.has(element);
      seen.add(element);
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return {
        repeat,
        body: element === document.body,
        ui:
          element instanceof HTMLElement ? (element.dataset.ui ?? null) : null,
        html: element.outerHTML.slice(0, 80),
        focusVisible: element.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
        inViewport:
          box.right > 0 &&
          box.bottom > 0 &&
          box.left < window.innerWidth &&
          box.top < window.innerHeight,
      };
    });
    if (stop.body || stop.repeat) break;
    stops.push(stop);
  }
  return stops;
}

test('the keyboard reaches every control, and focus is always visible', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const visits: [string, () => Promise<unknown>][] = [
    ['/', () => page.goto('/')],
    [
      '/report/sample/shopify-store',
      () => page.goto('/report/sample/shopify-store'),
    ],
    ['/tools/ai-robots-txt', () => page.goto('/tools/ai-robots-txt')],
    ['/developers', () => page.goto('/developers')],
    ['the lumen report', () => ensureReport(page, SCANS.lumen)],
  ];
  for (const [label, visit] of visits) {
    await visit();
    // Start from the top of the document, as a visitor who has just arrived.
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });
    const stops = await tabThrough(page);
    expect(stops.length, label).toBeGreaterThanOrEqual(8);
    expect(stops[0].ui, label).toBe('skip-link');
    for (const stop of stops) {
      const where = `${label}: ${stop.html}`;
      expect(stop.focusVisible, where).toBe(true);
      expect(stop.outlineStyle, where).not.toBe('none');
      expect(stop.outlineWidth, where).toBeGreaterThanOrEqual(2);
      expect(stop.inViewport, where).toBe(true);
    }

    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-ui="skip-link"]'), label).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main'), label).toBeFocused();
  }
});

/** Where each animation on the page runs: inside the bot panel or elsewhere. */
function animationPlaces(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document.getAnimations().map((animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      return target?.closest('[data-ui="bot-panel"]') ? 'panel' : 'elsewhere';
    }),
  );
}

test('only the bot panel moves, and nothing moves under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const moving = await animationPlaces(page);
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((where) => where === 'panel')).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/', '/report/sample/shopify-store']) {
    await page.goto(path);
    expect(await animationPlaces(page), path).toEqual([]);
  }

  await submitScan(page, SLOW('motion'));
  await expect(
    page.locator('[data-ui="scan"] [data-row][data-state="pending"]').first(),
  ).toBeVisible();
  expect(await animationPlaces(page), 'while the scan runs').toEqual([]);
  await expect(page.locator('[data-ui="report"]')).toBeVisible({
    timeout: 40_000,
  });
  expect(await animationPlaces(page), 'once the report is in').toEqual([]);
});

test('a printed live report is a client document for the chosen platform', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await ensureReport(page, SCANS.lumen);
  await page.goto(reportHref(SCANS.lumen, 'wordpress'));
  await expect(page.locator('[data-ui="report"]')).toBeVisible();

  const fixes = page.locator('[data-ui="fix"]');
  expect(await fixes.count()).toBeGreaterThan(0);
  // The action bar, with its e-mail disclosure, is not printed ("Print" in the design
  // language); every other disclosure is.
  const closed = page.locator(
    'details:not([open]):not([data-ui="report-actions"] *) [data-part="content"]',
  );
  expect(await closed.count()).toBeGreaterThan(0);
  await expect(closed.first()).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  for (const selector of [
    '[data-ui="site-header"]',
    '[data-ui="tabs"]',
    '[data-ui="report-actions"]',
    'form',
    '[data-ui="copy"]',
    '[data-ui="print"]',
  ]) {
    // A renamed hook would otherwise leave nothing to check.
    const elements = await page.locator(selector).all();
    expect(elements.length, selector).toBeGreaterThan(0);
    for (const element of elements) {
      await expect(element, selector).toBeHidden();
    }
  }
  for (const fix of await fixes.all()) {
    await expect(fix).toBeVisible();
    // The version on screen, or the line that says there is none: exactly one of them.
    await expect(
      fix
        .locator('[data-ui="snippet"], [data-part="no-version"]')
        .filter({ visible: true }),
    ).toHaveCount(1);
  }
  for (const content of await closed.all()) {
    await expect(content).toBeVisible();
  }
  const snippets = page.locator('[data-ui="snippet"]');
  expect(await snippets.count()).toBeGreaterThan(0);
  for (const snippet of await snippets.all()) {
    if (await snippet.isVisible()) {
      await expect(snippet).toHaveAttribute('data-platform', 'wordpress');
    }
  }
  const pdf = await page.pdf();
  expect(pdf.byteLength).toBeGreaterThan(10_000);

  await page.goto(reportHref(SCANS.lumen));
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  let visibleSnippets = 0;
  for (const snippet of await snippets.all()) {
    if (await snippet.isVisible()) {
      visibleSnippets += 1;
      await expect(snippet).toHaveAttribute('data-platform', 'shopify');
    }
  }
  expect(visibleSnippets).toBeGreaterThan(0);
  let liquid = 0;
  for (const block of await page
    .locator('[data-ui="code-block"][data-lang="liquid"]')
    .all()) {
    if (await block.isVisible()) liquid += 1;
  }
  expect(liquid).toBeGreaterThan(0);
});
