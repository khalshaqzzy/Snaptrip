import { fileURLToPath } from 'node:url';
import {
  accessible,
  button,
  closeKoper,
  expect,
  isPhone,
  koper,
  noOverflow,
  signIn,
  tell,
  test,
  view,
} from './app.js';

const sample = (name: string) =>
  fileURLToPath(new URL(`../../../content/samples/${name}.pdf`, import.meta.url));
const photo = fileURLToPath(
  new URL('../../../content/media/seed/bali-temples-and-coffee/tegallalang.webp', import.meta.url),
);

test('plans a trip, books it from a file and undoes only the assistant', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page
    .getByLabel('Describe your trip')
    .fill('4 days in Bali from Jakarta for 2 people, 12-15 Feb 2027, max Rp 8.5 million, coffee');
  await button(page, 'Plan this trip').click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByText('4 days in Bali from Jakarta for 2 people').first()).toBeAttached();
  await expect(button(page, /Undo these changes|See changes|Details|^Undo$/)).toBeVisible({
    timeout: 25_000,
  });
  await closeKoper(page);
  await noOverflow(page);
  await accessible(page);

  // Choose another live fare.
  const flight = page.getByRole('article', { name: /CGK/ }).first();
  await flight.locator('[data-toggle]').click();
  await button(page, 'Compare flights').click();
  const dialog = page.getByRole('dialog');
  // The drafted flight can be booked. Another one can take its place.
  await dialog.getByRole('radio', { name: /In your plan/ }).press('Space');
  await expect(button(dialog, 'Book this flight')).toBeVisible();
  await dialog
    .getByRole('radio', { name: /^(?!.*In your plan)/s })
    .first()
    .press('Space');
  await accessible(page);
  await button(dialog, 'Use this flight').click();
  await expect(page.getByRole('link', { name: /Traveloka/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // Another way to travel, and a price the traveler found.
  await button(page, /to .*\. Change/).click();
  await dialog.getByRole('radio', { name: 'Scooter or ojek' }).press('Space');
  await expect(dialog.getByText(/beta/i).first()).toBeVisible();
  await button(dialog, 'Save ride').click();
  await expect(button(page, /by scooter.*Change/)).toBeVisible();
  await view(page, 'Budget');
  await button(page.getByRole('region', { name: 'Stay' }), /^Change price/).click();
  await dialog.getByRole('textbox').first().fill('850rb/malam');
  await button(dialog, 'Save price').click();
  await expect(button(page, 'Change price: Rp 2.550.000')).toBeVisible();

  // The confirmation file becomes a paid, locked flight only after a check.
  await view(page, 'Budget');
  await button(page, 'Add a booking file').click();
  await page.setInputFiles('[role=dialog] input[type=file]', sample('sample-flight-return'));
  const confirm = button(page, /^(Update|Add to) my plan/);
  await expect(confirm).toBeVisible();
  await accessible(page);
  await confirm.click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Rp 3.450.000').filter({ visible: true }).first()).toBeVisible();

  // Koper changes something; undo takes back only that.
  await tell(page, 'Add a coffee stop');
  const answer = koper(page)
    .getByRole('listitem')
    .filter({ hasText: /^Add a coffee stop/ });
  await expect(answer.getByLabel('What changed')).toBeVisible();
  await button(answer, /^Undo/).click();
  await expect(
    page
      .getByText(/^Taken back/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await closeKoper(page);
  await view(page, 'Budget');
  await expect(page.getByText('Rp 3.450.000').filter({ visible: true }).first()).toBeVisible();
});

test('fills in a new trip and signs in without losing it', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Describe your trip').fill('5 days in Bali for 2, vegetarian food');
  await button(page, 'Fill in the details').click();
  await page.waitForURL(/\/new$/);
  const place = page.getByRole('combobox', { name: 'City or island' });
  await expect(place).toHaveValue('Bali');
  await expect(page.getByLabel('Anything else?')).toHaveValue('vegetarian food');
  await noOverflow(page);
  await accessible(page);

  // Without a place there is nothing to plan, and the field says so.
  await place.fill('');
  await place.press('Escape');
  await button(page, 'Plan this trip').click();
  await expect(page.getByText('Add a city or an island')).toBeVisible();
  await expect(place).toBeFocused();
  await place.fill('sing');
  await expect(page.getByRole('option', { name: /Singapore/ })).toBeVisible();
  await place.press('ArrowDown');
  await place.press('Enter');
  await expect(place).toHaveValue('Singapore');

  await page.getByLabel('When').press('Enter');
  const calendar = page.getByRole('dialog', { name: 'Choose the first day' });
  await button(calendar, 'Next month').click();
  await calendar.locator('[data-date]:not([disabled])').nth(9).click();
  await accessible(page);
  await button(calendar, 'Done').click();
  await page.getByLabel('Budget for everyone').fill('12jt');
  await page.getByLabel('Leaving from').fill('Medan');
  await page.getByLabel('Leaving from').press('Escape');
  await button(page, 'Coffee').click();

  await button(page, 'Plan 5 days in Singapore').click();
  await button(page, 'Continue with Google').click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByRole('heading', { level: 1, name: '5 days in Singapore' })).toBeAttached();
  await expect(page.getByText(/from Medan/).first()).toBeAttached();
  await expect(button(page, /See changes|Details|^Undo$/)).toBeVisible({ timeout: 25_000 });
  await noOverflow(page);
  await accessible(page);

  // What is left is on a list that settles itself.
  if (!(await koper(page).isVisible())) await button(page, /Koper$/).click();
  const left = page.getByRole('region', { name: 'Left for you' });
  await button(left, /Left for you/).click();
  await expect(left.getByText('Dates set')).toBeVisible();
  await expect(button(left, 'Book')).toBeVisible();
  await accessible(page);
});

test('copies a public trip after signing in and puts a change back', async ({ page }) => {
  await page.goto('/explore');
  await page
    .getByRole('link', { name: /Bali temples and coffee hills/ })
    .first()
    .click();
  await page.waitForURL(/\/t\/bali-temples-and-coffee/);
  await button(page, 'Plan a similar trip').click();
  await page.getByLabel('Leaving from').fill('Surabaya');
  // Opens on the month that comes next, whatever today is.
  await page.getByLabel('When').click();
  const calendar = page.getByRole('dialog', { name: 'Choose the first day' });
  await button(calendar, 'Next month').click();
  await calendar
    .getByRole('button', { name: /^Friday/ })
    .last()
    .click();
  await button(calendar, 'Done').click();
  await page
    .getByLabel(/budget/i)
    .first()
    .fill('6jt');
  await accessible(page);
  await button(page, 'Create my trip').click();
  await button(page, 'Continue with Google').click();
  await page.waitForURL(/\/trip\//);
  await closeKoper(page);
  await button(page, 'Compare with the original').click();
  const dialog = page.getByRole('dialog');
  // One stop became another, and some may start later to fit the flight.
  const changed = dialog
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: /changed for you/ }) });
  const place = changed
    .getByRole('listitem')
    .filter({ hasText: /The first place is closed|Closer/ });
  await expect(place).toBeVisible({ timeout: 20_000 });
  await noOverflow(page);
  await accessible(page);
  await button(place, /Put back/).click();
  await expect(place).toBeHidden();
});

test('publishes a trip with a photo and takes it down again', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await page.goto(`${new URL(page.url()).pathname}/publish`);
  await page.locator('input[type=file]').first().setInputFiles(photo);
  await expect(button(page, /^Remove/)).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await button(page, /^Publish/).click();
  const open = page
    .getByRole('link', { name: /Open|View/ })
    .filter({ visible: true })
    .first();
  await expect(open).toBeVisible({ timeout: 15_000 });
  const story = (await open.getAttribute('href'))!;
  await page.goto(story);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await accessible(page);
  await button(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Unpublish' }).click();
  await page
    .getByRole('dialog')
    .or(page.getByRole('alertdialog'))
    .getByRole('button', { name: /Unpublish/ })
    .click();
  await expect(page.getByText(/^Unpublished/).first()).toBeVisible();
  await page.goto(story);
  await expect(page.getByText(/no longer/i).first()).toBeVisible();
});

for (const [city, expected] of [
  ['Singapore', /MRT|line|stops/i],
  ['Tokyo', /No travel time for this here/],
] as const) {
  test(`explains how to get around in ${city}`, async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await page
      .getByLabel('Describe your trip')
      .fill(`3 days in ${city} for 2 from Jakarta by train`);
    await button(page, 'Plan this trip').click();
    await page.waitForURL(/\/trip\//);
    await expect(button(page, /Undo these changes|See changes|Details|^Undo$/)).toBeVisible({
      timeout: 25_000,
    });
    await closeKoper(page);
    await button(page, /to .*\. Change/).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Train and bus' }).press('Space');
    await expect(dialog.getByText(expected).first()).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Google Maps/ })).toBeVisible();
    await accessible(page);
    await noOverflow(page);
  });
}

test('moves a stop and talks to Koper with the keyboard alone', async ({ page }) => {
  test.skip(isPhone(page), 'A phone has no keyboard');
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).press('Enter');
  await page.waitForURL(/\/trip\//);

  const stops = page.getByRole('article');
  const names = () => stops.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')));
  await expect(stops.nth(2)).toBeVisible();
  const before = await names();
  await stops.nth(1).locator('[data-toggle]').press('Alt+ArrowDown');
  await expect.poll(names).not.toEqual(before);
  const moved = page.getByRole('article', { name: before[1]!, exact: true });
  await expect(moved.locator('[data-toggle]')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(names).toEqual(before);

  await button(page, 'Ask Koper').press('Enter');
  await expect(page.getByLabel('Message to Koper')).toBeFocused();
  await page.keyboard.type('[concurrent] check my stops');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(page.getByText('Checked your stops').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Ask Koper')).toBeFocused();
});
