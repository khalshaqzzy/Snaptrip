import type { Page, Route } from '@playwright/test';
import { button, closeKoper, expect, koper, signIn, tell, test } from './app.js';

/** What can go wrong between a browser and the real API. The mock has its own version of this. */

const order = (page: Page) =>
  page.getByRole('article').evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')));
const moveSecondStop = (page: Page) =>
  page.getByRole('article').nth(1).locator('[data-toggle]').press('Alt+ArrowDown');

async function openTrip(page: Page): Promise<string[]> {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByRole('article').nth(2)).toBeVisible();
  return (await order(page)) as string[];
}

test('keeps an edit while the server is away, and saves it once', async ({ page }) => {
  const before = await openTrip(page);
  const fail = (route: Route) => route.fulfill({ status: 502, body: 'Bad gateway' });
  await page.route('**/api/trips/*/ops', fail);
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  const moved = await order(page);
  expect(moved).not.toEqual(before);

  await page.unroute('**/api/trips/*/ops', fail);
  // The answer is lost on the way back, so the browser sends the same edit again.
  let lost = 0;
  await page.route('**/api/trips/*/ops', async (route) => {
    if (lost++) return route.continue();
    await route.fetch();
    return route.abort();
  });
  await button(page, 'Try again').click();
  await button(page, 'Try again').click();
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await page.reload();
  await expect.poll(() => order(page)).toEqual(moved);
});

test('keeps what was typed when the session ends, and goes on after signing in', async ({
  page,
}) => {
  const before = await openTrip(page);
  await page.context().clearCookies();
  await moveSecondStop(page);
  const alert = page.getByRole('alert').filter({ hasText: 'Sign in again to save your changes' });
  await expect(alert).toBeVisible();
  const moved = await order(page);
  expect(moved).not.toEqual(before);
  await button(alert, 'Continue with Google').click();
  await expect(alert).toBeHidden();
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await expect.poll(() => order(page)).toEqual(moved);
});

test('goes on by itself when the traveler signed in again in another tab', async ({ page }) => {
  await openTrip(page);
  const over = (route: Route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: 'Sign in' } });
  await page.route('**/api/trips/*/ops', over);
  await moveSecondStop(page);
  const alert = page.getByRole('alert').filter({ hasText: 'Sign in again to save your changes' });
  await expect(alert).toBeVisible();
  await page.unroute('**/api/trips/*/ops', over);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(alert).toBeHidden();
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
});

test('can stop Koper after the first try did not arrive', async ({ page }) => {
  await openTrip(page);
  const fail = (route: Route) => route.fulfill({ status: 500, body: '' });
  await page.route('**/api/runs/*/stop', fail);
  // It stays at work for as long as the test needs.
  await page.route('**/api/runs/*/events**', (route) => route.abort());
  await tell(page, 'Add a coffee stop');
  const stop = button(koper(page), 'Stop');
  const asked = page.waitForResponse('**/api/runs/*/stop');
  await stop.click();
  await asked;
  await expect(stop).toBeEnabled();
});

test('asks once for a trip that was refused, and leaves a way out', async ({ page }) => {
  await openTrip(page);
  let asked = 0;
  await page.route(/\/api\/trips\/[^/]+$/, (route) => {
    asked += 1;
    return route.fulfill({
      status: 429,
      headers: { 'retry-after': '30' },
      json: { code: 'RATE_LIMITED', message: 'Too many at once', retryAfterMs: 30_000 },
    });
  });
  await page.reload();
  await expect(page.getByText('This trip could not be loaded')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(asked).toBe(1);
  await page.getByRole('link', { name: 'My trips' }).click();
  await page.waitForURL('**/trips');
});

test('follows a run through a lost connection and a reload', async ({ page }) => {
  await openTrip(page);
  let cuts = 0;
  await page.route('**/api/runs/*/events**', (route) =>
    cuts++ < 2 ? route.abort() : route.continue(),
  );
  await tell(page, 'Please check my stops');
  const done = koper(page).getByText('Checked your stops');
  await expect(done.first()).toBeVisible({ timeout: 20_000 });
  expect(cuts).toBeGreaterThan(2);
  const count = await done.count();
  await page.reload();
  await expect(koper(page)).toBeVisible();
  await expect(done).toHaveCount(count);

  // The run goes on without the page, and the page finds it again.
  await tell(page, 'Add a coffee stop');
  await expect(button(koper(page), 'Stop')).toBeVisible();
  await page.reload();
  await expect(koper(page)).toBeVisible();
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 20_000 });
  await closeKoper(page);
  await expect(page.getByRole('article', { name: /Afternoon coffee/ })).toHaveCount(1);
});

test('shows an edit and a message of another tab', async ({ page }) => {
  await openTrip(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(other.getByRole('article').nth(2)).toBeVisible();
  await moveSecondStop(other);
  await expect(other.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  const moved = await order(other);
  await tell(other, 'Please check my stops');
  await expect(koper(other).getByText('Checked your stops').first()).toBeVisible();
  await other.close();
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect.poll(() => order(page)).toEqual(moved);
  await expect(page.getByText('Checked your stops').first()).toBeAttached();
});

test('hides trips of others, and says when a page is gone', async ({ page, browser }) => {
  await openTrip(page);
  const address = page.url();
  const stranger = await browser.newContext();
  const theirs = await stranger.newPage();
  await theirs.goto(address);
  await expect(theirs.getByText(/Sign in/).first()).toBeVisible();
  await stranger.close();
  await page.goto('/t/there-is-no-such-trip');
  await expect(page.getByRole('heading', { name: 'There is no trip here' })).toBeVisible();
});

test('browses without an account and without paid services', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    const { hostname, pathname } = new URL(r.url());
    if (hostname !== 'localhost' || pathname.startsWith('/api')) calls.push(hostname + pathname);
  });
  await page.goto('/explore');
  await page
    .getByRole('link', { name: /Bali temples and coffee hills/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(calls.filter((call) => !call.startsWith('localhost'))).toEqual([]);
  expect([...new Set(calls)].sort()).toEqual([
    'localhost/api/auth/me',
    'localhost/api/feed',
    'localhost/api/stories/bali-temples-and-coffee',
  ]);
});
