import type { Page } from '@playwright/test';
import { button, closeKoper, expect, isPhone, koper, signIn, tell, test, view } from './app.js';

/** Makes the mock server fail the way a poor connection or an old session does. */
const flags = (page: Page, value: object) =>
  page.evaluate((v) => sessionStorage.setItem('snaptrip-mock-flags', JSON.stringify(v)), value);
const order = (page: Page) =>
  page.getByRole('article').evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')));

async function openTrip(page: Page): Promise<string[]> {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByRole('article').nth(2)).toBeVisible();
  return (await order(page)) as string[];
}
const moveSecondStop = (page: Page) =>
  page.getByRole('article').nth(1).locator('[data-toggle]').press('Alt+ArrowDown');

test('keeps an edit that could not be saved, also after a reload', async ({ page }) => {
  const before = await openTrip(page);
  await flags(page, { failSave: 2 });
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  const moved = await order(page);
  expect(moved).not.toEqual(before);

  await button(page, 'Try again').click();
  await expect(button(page, 'Not saved')).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await expect.poll(() => order(page)).toEqual(moved);
  await page.reload();
  await expect.poll(() => order(page)).toEqual(moved);
});

test('saves the edit after signing in again', async ({ page }) => {
  const before = await openTrip(page);
  await flags(page, { expireSession: true });
  await moveSecondStop(page);
  const alert = page.getByRole('alert').filter({ hasText: 'Sign in again to save your changes' });
  await expect(alert).toBeVisible();
  const moved = await order(page);
  expect(moved).not.toEqual(before);
  page.on('dialog', (d) => void d.accept());
  await button(alert, 'Continue with Google').click();
  await expect(alert).toBeHidden();
  await expect.poll(() => order(page)).toEqual(moved);
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
});

test('rebuilds the conversation after a lost connection and a reload', async ({ page }) => {
  await openTrip(page);
  await tell(page, '[disconnect] [concurrent] check my stops');
  const done = koper(page).getByText('Checked your stops');
  await expect(done.first()).toBeVisible({ timeout: 20_000 });
  const count = await done.count();
  // The panel was open, so it is open again.
  await page.reload();
  await expect(koper(page)).toBeVisible();
  await expect(done).toHaveCount(count);

  // The mock server restarts with the page, so a run in progress is interrupted and can go on.
  await tell(page, '[slow] Add a coffee stop');
  await expect(button(koper(page), 'Stop')).toBeVisible();
  await page.reload();
  await expect(koper(page)).toBeVisible();
  await button(koper(page), 'Continue').click();
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 25_000 });
});

test('asks about the booking when the traveler returns from the booking site', async ({ page }) => {
  await page.context().route(/traveloka|tiket\.com|booking\.com/, (r) => r.fulfill({ body: '' }));
  await signIn(page);
  await page.goto('/');
  await page.getByLabel('Describe your trip').fill('2 days in Yogyakarta from Jakarta by train');
  await button(page, 'Plan this trip').click();
  await page.waitForURL(/\/trip\//);
  await expect(button(page, /See changes|Details|^Undo$/)).toBeVisible({ timeout: 25_000 });
  await closeKoper(page);
  const stay = page.getByRole('article', { name: /^Homestay/ });
  await stay.locator('[data-toggle]').press('Enter');
  await button(stay, 'Compare stays').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio').nth(1).press('Space');
  await button(dialog, 'Use this stay').click();
  const site = page.context().waitForEvent('page');
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /Traveloka/ })
    .click();
  await (await site).close();
  // Headless tabs never lose the focus, so coming back is said out loud.
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(page.getByText(/Did you book/).first()).toBeVisible();
  await expect(page.getByRole('article').first()).toBeVisible();
});

test('goes back from what lies over the plan before it leaves the trip', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  const trip = page.url();
  await expect(page.getByRole('article').first()).toBeVisible();
  await closeKoper(page);
  if (isPhone(page)) {
    await button(page, /Koper$/).click();
    await expect(koper(page)).toBeVisible();
    await page.goBack();
    await expect(koper(page)).toBeHidden();
    expect(page.url()).toBe(trip);
    await view(page, 'Budget');
    await page.goBack();
    await expect(page.getByRole('article').first()).toBeVisible();
    expect(page.url()).toBe(trip);
  }
  await button(page, /^Add a stop|^Add stop/).click();
  const dialog = page.getByRole('dialog', { name: 'Add a stop' });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  expect(page.url()).toBe(trip);
  await page.goBack();
  await page.waitForURL('**/trips');
});

test('adds a stop once, however often it is pressed', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await closeKoper(page);
  await button(page, /^Add a stop|^Add stop/).click();
  const dialog = page.getByRole('dialog', { name: 'Add a stop' });
  await dialog.getByLabel('Name').fill('Batik workshop');
  await button(dialog, 'Add stop').dblclick();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('article', { name: /Batik workshop/ })).toHaveCount(1);
});
