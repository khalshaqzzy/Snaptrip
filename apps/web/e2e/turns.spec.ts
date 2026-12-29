import type { Page } from '@playwright/test';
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
} from './app.js';

// Koper on scripts of the mock, which stand for long work. The same loop on the real API is tested there.

async function openTrip(page: Page): Promise<void> {
  await signIn(page);
  await page.getByRole('link', { name: '4 days in Bali' }).click();
  await page.waitForURL(/\/trip\//);
  await expect(page.getByRole('article').nth(2)).toBeVisible();
}

test('speaks while it works, answers with links and times, and asks what it needs', async ({
  page,
}) => {
  await openTrip(page);
  await tell(page, '[long] Make it calmer');
  const panel = koper(page);
  await expect(panel.getByText('I take this as a slower trip').first()).toBeVisible();
  await expect(panel.getByText('Which way should I go?').first()).toBeVisible();
  await expect(panel.getByText(/ takes .*\d+ min/).first()).toBeVisible();
  await expect(panel.getByText('Travel times from Google Maps.')).toBeVisible();
  await expect(panel.getByText(/600\.000, 1 stop changes, needs your yes/)).toBeVisible();
  await noOverflow(page);
  await accessible(page);

  // Several answers go together, and what is left open is for Koper.
  await button(panel, /A lighter day/).click();
  await button(panel, /Coffee stops/).click();
  await button(panel, /Viewpoints/).click();
  await button(panel, 'Send answers').click();
  await expect(panel.getByText(/Which way should I go\? A lighter day/)).toBeVisible();
  await expect(
    panel.getByText(/What may go if there is no room\? Coffee stops, Viewpoints/),
  ).toBeVisible();
});

test('goes to the stop that an answer names', async ({ page }) => {
  await openTrip(page);
  await tell(page, '[long] Make it calmer');
  const answer = koper(page).locator('p', { hasText: 'The ride from' }).last();
  const link = answer.getByRole('link').first();
  await expect(link).toBeVisible();
  const name = (await link.textContent())!.trim();
  await link.click();
  await expect(page.getByRole('article', { name }).first()).toBeInViewport();
});

test('names many stops in one answer, and keeps the place while one is looked at', async ({
  page,
}) => {
  await openTrip(page);
  await tell(page, '[stops] Fit the days to my flights');
  const panel = koper(page);
  await expect(panel.getByText('before local rides')).toBeVisible();
  await expect(panel.getByRole('listitem').getByRole('link')).toHaveCount(9);
  await expect(panel.getByText('[[')).toHaveCount(0);
  await noOverflow(page);
  await accessible(page);
  if (!isPhone(page)) return;
  // On a small phone the panel covers the plan, so looking at a stop closes it.
  await page.setViewportSize({ width: 360, height: 420 });
  await noOverflow(page);
  const link = panel.getByRole('link', { name: 'Tirta Empul spring temple' });
  await link.click();
  await expect(page.getByRole('article', { name: 'Tirta Empul spring temple' })).toBeInViewport();
  await button(page, /Koper$/).click();
  await expect(link).toBeInViewport();
});

test('takes a message into the work, or stops for it', async ({ page }) => {
  await openTrip(page);
  const panel = koper(page);
  await tell(page, '[listen] Check the rides');
  await expect(button(panel, 'Stop')).toBeVisible();
  await tell(page, 'No early mornings please');
  await expect(panel.getByText('Heard: No early mornings please').first()).toBeVisible();
  await expect(panel.getByText('No early mornings please', { exact: true })).toBeVisible();

  await tell(page, '[slow] Check the rides');
  await expect(button(panel, 'Stop')).toBeVisible();
  await page.getByLabel('Message to Koper').filter({ visible: true }).fill('[listen] Look again');
  await noOverflow(page);
  await accessible(page);
  await button(panel, 'Stop and send').click();
  await expect(panel.getByText('[listen] Look again').first()).toBeVisible();
  await expect(button(panel, 'Stop')).toBeEnabled();
  await tell(page, 'Only day 2');
  await expect(panel.getByText('Heard: Only day 2').first()).toBeVisible();
});

test('shows what Koper keeps in mind, and forgets it when asked', async ({ page }) => {
  await openTrip(page);
  await tell(page, '[long] Make it calmer');
  await expect(button(koper(page), 'You decide')).toBeVisible();
  await closeKoper(page);
  await button(page, /^Change trip details/).click();
  const details = page.getByRole('dialog', { name: 'Trip details' });
  await expect(details.getByText('Koper keeps in mind')).toBeVisible();
  await accessible(page);
  await button(details, 'Forget: Less time in the car').click();
  await expect(details.getByText('Koper keeps in mind')).toBeHidden();
});
