import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';

export { expect } from '@playwright/test';

/** Pages that never load Google Maps, so a test run uses no map quota. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/maps.googleapis.com/**', (r) => r.abort());
    await page.context().route(/traveloka|tiket\.com|booking\.com/, (r) => r.fulfill({ body: '' }));
    await use(page);
    expect(errors, 'uncaught errors').toEqual([]);
  },
});

export const isPhone = (page: Page) => page.viewportSize()!.width < 700;
/** The visible one of a control that exists once per layout. */
export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole('button', { name }).filter({ visible: true }).first();

export async function signIn(page: Page): Promise<void> {
  await page.goto('/trips');
  await button(page, 'Continue with Google').click();
  await expect(page.getByRole('link', { name: '4 days in Bali' })).toBeVisible();
}

export async function closeKoper(page: Page): Promise<void> {
  const close = button(page, 'Close Koper');
  if (await close.isVisible()) await close.click();
}

export const koper = (page: Page) => page.getByRole('complementary', { name: 'Koper' });

/** Opens Koper and sends a message. */
export async function tell(page: Page, text: string): Promise<void> {
  const box = page.getByLabel('Message to Koper').filter({ visible: true });
  if (!(await box.isVisible())) await button(page, /Koper$/).click();
  await box.fill(text);
  await box.press('Enter');
}

/** Switches between plan, map and budget in either layout. */
export async function view(page: Page, name: 'Plan' | 'Budget'): Promise<void> {
  await page
    .getByRole(isPhone(page) ? 'button' : 'radio', { name, exact: true })
    .filter({ visible: true })
    .last()
    .click();
}

export async function noOverflow(page: Page): Promise<void> {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(extra, 'sideways scroll').toBeLessThanOrEqual(0);
}

export async function accessible(page: Page): Promise<void> {
  // Colours are checked at rest, not halfway through an entrance.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== 'running' ||
          a.timeline !== document.timeline ||
          a.effect?.getTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 200)).join(' | ')}`),
  ).toEqual([]);
}
