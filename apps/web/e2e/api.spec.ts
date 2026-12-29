import { fileURLToPath } from 'node:url';
import type { Page, Route } from '@playwright/test';
import { button, closeKoper, expect, koper, signIn, tell, test, view } from './app.js';

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../content/samples/${name}.pdf`, import.meta.url));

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

/** The first request arrives, and its answer does not. */
async function loseFirstAnswer(page: Page, url: string | RegExp): Promise<void> {
  await loseAnswers(page, url, 1);
}
async function loseAnswers(page: Page, url: string | RegExp, count: number): Promise<void> {
  let lost = 0;
  await page.route(url, async (route) => {
    if (route.request().method() === 'GET' || lost++ >= count) return route.continue();
    await route.fetch();
    return route.abort();
  });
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
  await loseFirstAnswer(page, '**/api/trips/*/ops');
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

test('publishes after a refused title was changed', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await page.goto(`${new URL(page.url()).pathname}/publish`);
  const title = page.getByLabel('Title');
  const publish = button(page, /^Publish$/).filter({ visible: true });
  await title.fill('4 days in Bali, call 0812-3456-7890');
  await publish.click();
  await expect(page.getByRole('alert').first()).toContainText('The title');
  await expect(publish).toBeDisabled();
  await title.fill('4 days in Bali');
  await expect(page.getByText('The title has')).toHaveCount(0);
  await publish.click();
  await expect(page.getByRole('link', { name: 'View page' }).filter({ visible: true })).toBeVisible(
    { timeout: 15_000 },
  );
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

test('opens the plan when what was said before cannot be read', async ({ page }) => {
  await openTrip(page);
  await tell(page, 'Please check my stops');
  await expect(koper(page).getByText('Checked your stops').first()).toBeVisible();
  let asked = 0;
  await page.route('**/api/runs/*/events**', (route) => {
    asked += 1;
    return route.fulfill({ status: 503, body: '' });
  });
  await closeKoper(page);
  await page.reload();
  await expect(page.getByRole('article').nth(2)).toBeVisible({ timeout: 6000 });
  await tell(page, '');
  await expect(koper(page).getByText(/could not be loaded/)).toBeVisible();
  expect(asked).toBeLessThanOrEqual(6);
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
  await expect(theirs.getByRole('main').getByText('Trips are private')).toBeVisible();
  await expect(theirs.getByRole('link', { name: 'Home' })).toBeVisible();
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

test('takes a change back once when the answer is lost', async ({ page }) => {
  const before = await openTrip(page);
  await moveSecondStop(page);
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await expect.poll(() => order(page)).not.toEqual(before);
  await loseFirstAnswer(page, '**/api/trips/*/undo/mutation/*');
  await button(page, /^Undo: /).click();
  await expect(page.getByText(/^Undid: /)).toBeVisible();
  await expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await page.reload();
  await expect.poll(() => order(page)).toEqual(before);
});

test('follows a message whose answer was lost, and sends it once', async ({ page }) => {
  await openTrip(page);
  await loseFirstAnswer(page, /\/api\/trips\/[^/]+\/runs$/);
  await tell(page, 'Add a coffee stop');
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 20_000 });
  await expect(koper(page).getByText('Add a coffee stop')).toHaveCount(1);
  await expect(koper(page).getByRole('alert')).toHaveCount(0);
});

test('keeps a message that was sent before the conversation had loaded', async ({ page }) => {
  await openTrip(page);
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route(/\/api\/trips\/[^/]+\/runs$/, async (route) => {
    if (route.request().method() === 'GET') await held;
    return route.continue();
  });
  // A reload waits for the conversation. Coming from another page does not.
  await page.goto('/trips');
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await expect(page.getByRole('article').nth(2)).toBeVisible();
  await tell(page, 'Add a coffee stop');
  await page.waitForTimeout(300);
  go();
  await expect(koper(page).getByText('Add a coffee stop')).toBeVisible();
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 20_000 });
  await expect(koper(page).getByText('Add a coffee stop')).toHaveCount(1);
});

test('never takes back an older answer than the last one', async ({ page }) => {
  await openTrip(page);
  await tell(page, 'Add a coffee stop');
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 20_000 });
  await expect(button(koper(page), 'Send')).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await tell(other, 'Please check my stops');
  await expect(koper(other).getByText('Checked your stops').first()).toBeVisible();
  await tell(page, 'undo that');
  await expect(page.getByText(/newer answer from another window/)).toBeVisible();
  await expect(koper(page).getByText('Checked your stops').first()).toBeVisible();
  await expect(page.getByLabel('Message to Koper')).toHaveValue('undo that');
  await expect(koper(page).getByText(/^Taken back/)).toHaveCount(0);
});

test('shows both sides of a clash, also after a reload', async ({ page }) => {
  await openTrip(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  const rename = async (where: Page, name: string) => {
    const stop = where.getByRole('article', { name: /Tanah Lot/ });
    await stop.locator('[data-toggle]').click();
    await stop.getByLabel('Name').fill(name);
    await stop.getByLabel('Name').press('Enter');
  };
  await expect(other.getByRole('article').nth(2)).toBeVisible();
  await rename(other, 'Tanah Lot at low tide');
  await expect(other.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await rename(page, 'Tanah Lot at sunset');
  const notice = page.getByRole('alert').filter({ hasText: 'also changed in another window' });
  await expect(notice).toContainText('This change: Tanah Lot at sunset');
  await expect(notice).toContainText('The other: Tanah Lot at low tide');
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(notice).toBeVisible();
  // Koper would work on a plan that is not the one on screen.
  await tell(page, 'Add a coffee stop');
  await expect(koper(page).getByText(/One of your changes clashes/)).toBeVisible();
  await expect(page.getByLabel('Message to Koper')).toHaveValue('Add a coffee stop');
  await closeKoper(page);
  await button(notice, 'Use this change').click();
  await expect(notice).toBeHidden();
  await expect(page.getByRole('article', { name: /Tanah Lot at sunset/ })).toBeVisible();
});

test('says that it is offline when a page cannot be fetched, and leads back', async ({ page }) => {
  await signIn(page);
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'Explore' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await button(page, 'Go back').click();
  await expect(page.getByRole('link', { name: '4 days in Bali' })).toBeVisible();
  await page.getByRole('link', { name: 'Explore' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeHidden();
});

test('really takes back an edit that was saved without an answer', async ({ page }) => {
  const before = await openTrip(page);
  await loseAnswers(page, '**/api/trips/*/ops', 3);
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  await button(page, /^Undo: /).click();
  await expect(page.getByText(/^Undid: /)).toBeVisible();
  await expect.poll(() => order(page)).toEqual(before);
  await page.reload();
  await expect(page.getByRole('article').nth(2)).toBeVisible();
  expect(await order(page)).toEqual(before);
});

test('gives up on a request that never answers, and sends it again', async ({ page }) => {
  await openTrip(page);
  let asked = 0;
  await page.route('**/api/trips/*/ops', (route) => (asked++ ? route.continue() : undefined));
  await moveSecondStop(page);
  const saved = page.getByRole('status').getByText('Saved', { exact: true });
  await expect(saved).toBeHidden();
  await expect(saved).toBeAttached({ timeout: 20_000 });
  expect(asked).toBe(2);
});

test('does not send a message while changes are not saved', async ({ page }) => {
  await openTrip(page);
  let started = 0;
  await page.route('**/api/trips/*/ops', (route) => route.fulfill({ status: 502, body: '' }));
  await page.route(/\/api\/trips\/[^/]+\/runs$/, (route) => {
    if (route.request().method() === 'POST') started += 1;
    return route.continue();
  });
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  await tell(page, 'Add a coffee stop');
  await expect(koper(page).getByText(/Your last changes are not saved yet/)).toBeVisible();
  await expect(page.getByLabel('Message to Koper')).toHaveValue('Add a coffee stop');
  expect(started).toBe(0);
  // Once they are saved there is nothing left to say about it.
  await page.unroute('**/api/trips/*/ops');
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(koper(page).getByText(/Your last changes are not saved yet/)).toBeHidden();
  expect(started).toBe(0);
});

test('does nothing later that was asked for without a connection', async ({ page }) => {
  await signIn(page);
  const card = page.getByRole('link', { name: '4 days in Bali' });
  await expect(card).toBeVisible();
  let sent = 0;
  await page.route('**/api/trips/*', (route) => {
    if (route.request().method() === 'DELETE') sent += 1;
    return route.continue();
  });
  await button(page, /^More for 4 days in Bali/).click();
  await page.getByRole('menuitem', { name: 'Delete trip' }).click();
  const dialog = page.getByRole('dialog');
  await page.context().setOffline(true);
  await button(dialog, 'Delete trip').click();
  await expect(dialog.getByRole('alert')).toContainText('could not be reached');
  await button(dialog, 'Keep trip').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('You are offline')).toBeVisible();
  // Only the try that failed at once.
  expect(sent).toBe(1);
  await page.context().setOffline(false);
  await expect(page.getByText('You are offline')).toBeHidden();
  await page.waitForTimeout(1500);
  expect(sent).toBe(1);
  await expect(card).toBeVisible();
});

test('takes back an edit that was made without a connection', async ({ page }) => {
  const before = await openTrip(page);
  let sent = 0;
  await page.context().setOffline(true);
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  await button(page, /^Undo: /).click();
  await expect(page.getByText(/^Undid: /)).toBeVisible();
  await expect.poll(() => order(page)).toEqual(before);
  await page.route('**/api/trips/*/ops', (route) => {
    sent += 1;
    return route.continue();
  });
  await page.context().setOffline(false);
  await page.waitForTimeout(1500);
  expect(sent).toBe(0);
  expect(await order(page)).toEqual(before);
});

test('does not pull the traveler away from another page', async ({ page }) => {
  await signIn(page);
  await page.goto('/new');
  await page.route('**/api/trips', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
    return route.continue();
  });
  await page.getByRole('combobox', { name: 'City or island' }).fill('Bali');
  await page.keyboard.press('Escape');
  await button(page, 'Plan 4 days in Bali').click();
  await page.getByRole('link', { name: 'Snaptrip home' }).click();
  await expect(page.getByText('Your trip is being planned')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  await button(page, 'Open').click();
  await page.waitForURL(/\/trip\//);
});

test('publishes nothing while a change is not saved', async ({ page }) => {
  await openTrip(page);
  await page.route('**/api/trips/*/ops', (route) => route.fulfill({ status: 502, body: '' }));
  await moveSecondStop(page);
  await expect(page.getByRole('alert').getByText('Your changes are not saved yet')).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${new URL(page.url()).pathname}/publish`);
  const notice = page.getByRole('alert').filter({ hasText: 'Your last changes are not saved yet' });
  await expect(notice).toBeVisible();
  const publish = button(page, /^Publish$/).filter({ visible: true });
  await expect(publish).toBeDisabled();
  await page.unroute('**/api/trips/*/ops');
  await button(notice, 'Try again').click();
  await expect(notice).toBeHidden();
  await expect(publish).toBeEnabled();
});

test('offers no undo for a change that clashed', async ({ page }) => {
  await openTrip(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(other.getByRole('article').nth(2)).toBeVisible();
  await moveSecondStop(page);
  const saved = (where: Page) => where.getByRole('status').getByText('Saved', { exact: true });
  await expect(saved(page)).toBeAttached();
  // The other window does not know of it yet and moves the same stop.
  await other.route('**/api/trips/*', (route) => route.abort());
  await moveSecondStop(other);
  await expect(other.getByRole('alert').filter({ hasText: 'in another window' })).toBeVisible();
  await expect(button(other, /^Undo$/)).toHaveCount(0);
  await expect(button(other, 'Choose')).toBeVisible();
});

test('does not take back an answer when the last change was made elsewhere', async ({ page }) => {
  await openTrip(page);
  await tell(page, 'Add a coffee stop');
  await expect(koper(page).getByLabel('What changed').last()).toBeVisible({ timeout: 20_000 });
  await expect(button(koper(page), 'Send')).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(other.getByRole('article').nth(2)).toBeVisible();
  await closeKoper(other);
  await moveSecondStop(other);
  await expect(other.getByRole('status').getByText('Saved', { exact: true })).toBeAttached();
  await tell(page, 'undo that');
  await expect(page.getByText(/made by hand, and not from this page/)).toBeVisible();
  await expect(koper(page).getByText(/^Taken back/)).toHaveCount(0);
});

test('shows a trip as published although the answer was lost', async ({ page }) => {
  await openTrip(page);
  await page.goto(`${new URL(page.url()).pathname}/publish`);
  await loseFirstAnswer(page, '**/api/trips/*/publish');
  await button(page, /^Publish$/).click();
  await expect(page.getByRole('link', { name: 'View page' }).filter({ visible: true })).toBeVisible(
    { timeout: 15_000 },
  );
  await expect(page.getByText('Not published')).toHaveCount(0);
});

test('confirms a booking file once when the answer is lost', async ({ page }) => {
  await openTrip(page);
  await loseFirstAnswer(page, '**/api/proofs/*/confirm');
  await closeKoper(page);
  await view(page, 'Budget');
  await button(page, 'Add a booking file').click();
  await page.setInputFiles('[role=dialog] input[type=file]', sample('sample-flight-return'));
  const confirm = button(page, /^(Update|Add to) my plan/);
  await expect(confirm).toBeVisible({ timeout: 20_000 });
  await confirm.click();
  await expect(page.getByText(/is in your plan and locked/)).toBeVisible();
  await expect(page.getByText('Rp 3.450.000').filter({ visible: true }).first()).toBeVisible();
  await button(page, /^Undo: Booking of/).click();
  await expect(page.getByText(/^Undid: Booking of/)).toBeVisible();
});

test('moves the trip to the dates of a booking file with one save', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page
    .getByLabel('Describe your trip')
    .fill('4 days in Bali from Jakarta for 2 people, 12-15 March 2027');
  await button(page, 'Plan this trip').click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByText('4 days are planned').first()).toBeVisible({ timeout: 25_000 });
  await closeKoper(page);
  await view(page, 'Budget');
  await button(page, 'Add a booking file').click();
  await page.setInputFiles('[role=dialog] input[type=file]', sample('sample-flight-return'));
  await button(page, 'Use these dates').click({ timeout: 20_000 });
  const details = page.getByRole('dialog', { name: 'Trip details' });
  await expect(details.getByLabel('When')).toContainText('12 – 15 Feb');
  await button(details, 'Save details').click();
  await expect(details).toBeHidden();
  await expect(button(page, /^Change trip details: Bali, 12 – 15 Feb/)).toBeVisible();
});

test('opens the trip when Koper cannot start on it', async ({ page }) => {
  await signIn(page);
  await page.route(/\/api\/trips\/[^/]+\/runs$/, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 429,
          json: { code: 'RATE_LIMITED', message: 'Koper needs a rest. You can edit by hand' },
        })
      : route.continue(),
  );
  await page.goto('/');
  await page.getByLabel('Describe your trip').fill('4 days in Solo');
  await button(page, 'Plan this trip').click();
  await page.waitForURL(/\/trip\//);
  await expect(
    page.getByText('Koper needs a rest').filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nothing planned yet' })).toBeVisible();
});

test('goes back from a sheet on a page that was opened from a link', async ({ page }) => {
  await signIn(page);
  const fresh = await page.context().newPage();
  await fresh.goto('/new');
  await fresh.getByLabel('When').click();
  await expect(fresh.getByRole('dialog')).toBeVisible();
  await fresh.goBack();
  await expect(fresh.getByRole('dialog')).toBeHidden();
  expect(new URL(fresh.url()).pathname).toBe('/new');
});

test('says that there is a new version, and stays until it is loaded', async ({ page }) => {
  await openTrip(page);
  await page.route(
    (url) => url.pathname === '/',
    (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script type="module" src="/assets/index-another.js"></script>',
      }),
  );
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.getByText('Snaptrip has a new version')).toBeVisible();
  // The message is there for the whole app, on other pages too.
  await page.getByRole('link', { name: 'My trips' }).first().click();
  await page.waitForURL(/\/trips$/);
  await expect(page.getByText('Snaptrip has a new version')).toBeVisible();
  const loaded = page.waitForEvent('load');
  await button(page, 'Reload').click();
  await loaded;
  await expect(page.getByText('Snaptrip has a new version')).toHaveCount(0);
});
