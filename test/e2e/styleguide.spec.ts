import { expect, test, type Locator } from '@playwright/test';
import { expectNoAxeViolations } from './support';

// The style guide shows every primitive in every state: these tests hold the design
// language's rules for accessibility, motion, scripting, print and small screens.

test('the style guide has no axe violations', async ({ page }) => {
  const response = await page.goto('/styleguide');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['x-robots-tag']).toBe('noindex');
  await expectNoAxeViolations(page);
});

test('only the bot panel moves, and nothing moves under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/styleguide');
  const moving = await page.evaluate(() =>
    document.getAnimations().map((animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      return target?.closest('[data-ui="bot-panel"]') ? 'panel' : 'elsewhere';
    }),
  );
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((where) => where === 'panel')).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('focus is visible on every kind of control', async ({ page }) => {
  await page.goto('/styleguide');
  const main = page.locator('main');
  const controls: [string, Locator][] = [
    ['a link', main.getByRole('link', { name: 'Read the method' })],
    ['a button', main.getByRole('button', { name: 'Scan again' })],
    ['a summary', main.locator('summary').first()],
    ['the text field', main.getByRole('textbox')],
    ['a code block', main.locator('pre.shiki').first()],
  ];
  for (const [name, control] of controls) {
    await control.focus();
    const outline = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        focused: element.matches(':focus-visible'),
        style: style.outlineStyle,
        width: Number.parseFloat(style.outlineWidth),
      };
    });
    expect(outline.focused, name).toBe(true);
    expect(outline.style, name).not.toBe('none');
    expect(outline.width, name).toBeGreaterThanOrEqual(2);
  }
});

test.describe('with clipboard access', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('the copy button copies the code', async ({ page }) => {
    await page.goto('/styleguide');
    const block = page.locator('[data-ui="code-block"]').first();
    const code = await block.locator('pre.shiki').innerText();
    const copy = block.locator('[data-ui="copy"]');
    await copy.getByRole('button').click();
    await expect(copy.getByRole('status')).toHaveText('Copied');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.trimEnd()).toBe(code.trimEnd());
    expect(copied).toContain('{% for group in robots.default_groups %}');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the copy and print buttons are hidden and disclosures still open', async ({
    page,
  }) => {
    await page.goto('/styleguide');
    await expect(page.locator('[data-ui="copy"]').first()).toBeHidden();
    await expect(page.locator('[data-ui="print"]')).toBeHidden();
    // The style guide's second disclosure starts closed.
    const closed = page.locator('[data-ui="disclosure"]').nth(1);
    await expect(closed).not.toHaveAttribute('open');
    const content = closed.locator('[data-part="content"]');
    await expect(content).toBeHidden();
    await closed.locator('summary').click();
    await expect(content).toBeVisible();
  });
});

test('print hides the chrome and prints code on white', async ({ page }) => {
  await page.goto('/styleguide');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('[data-ui="site-header"]')).toBeHidden();
  await expect(page.locator('[data-ui="tabs"]')).toBeHidden();
  await expect(page.locator('[data-ui="url-form"]')).toBeHidden();
  await expect(
    page.locator('details:not([open]) [data-part="content"]').first(),
  ).toBeVisible();
  const background = await page
    .locator('[data-ui="code-block"] pre.shiki')
    .first()
    .evaluate((pre) => getComputedStyle(pre).backgroundColor);
  expect(background).toBe('rgb(255, 255, 255)');
  // Bot-side accents print in their paper colours: signal-ink and warn-ink on white.
  const panel = page.locator('[data-ui="bot-panel"]').first();
  const colourOf = (selector: string) =>
    panel
      .locator(selector)
      .first()
      .evaluate((element) => getComputedStyle(element).color);
  expect(await colourOf('.text-signal')).toBe('rgb(11, 107, 58)');
  expect(await colourOf('.text-bot-warn')).toBe('rgb(138, 82, 0)');
  expect(await colourOf('.text-bot-fail')).toBe('rgb(163, 38, 15)');
  expect(await colourOf('.text-bot-dim')).toBe('rgb(74, 71, 61)');
});

test('inline code on the bot side keeps the bot colours', async ({ page }) => {
  await page.goto('/styleguide');
  const style = await page
    .locator('[data-ui="bot-panel"] :not(pre) > code')
    .first()
    .evaluate((code) => {
      const computed = getComputedStyle(code);
      return { background: computed.backgroundColor, color: computed.color };
    });
  expect(style).toEqual({
    background: 'rgb(26, 27, 22)',
    color: 'rgb(230, 227, 216)',
  });
});

test('the empty copy status stays in the accessibility tree', async ({
  page,
}) => {
  await page.goto('/styleguide');
  const status = page
    .locator('[data-ui="code-block"] [data-ui="copy"] [role="status"]')
    .first();
  await expect(status).toHaveText('');
  expect(
    await status.evaluate((element) => getComputedStyle(element).display),
  ).not.toBe('none');
});

test('nothing overflows at 390 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/styleguide');
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
