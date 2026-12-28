import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { TripDocument, TripOp } from '@snaptrip/shared';

export { expect } from '@playwright/test';

/** Pages that never load Google Maps, so a test run uses no map quota. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/maps.googleapis.com/**', (r) => r.abort());
    await page.context().route(/traveloka|tiket\.com|booking\.com/, (r) => r.fulfill({ body: '' }));
    await page.context().route('https://accounts.example.test/**', (route) => {
      const state = new URL(route.request().url()).searchParams.get('state')!;
      const query = new URLSearchParams({ state, code: `code-of-${travelerOf(page)}` });
      const back = `${test.info().project.use.baseURL}/api/auth/google/callback?${query}`;
      return route.fulfill({ status: 302, headers: { location: back } });
    });
    await use(page);
    expect(errors, 'uncaught errors').toEqual([]);
  },
});

/** The real API, and not the mock. */
export const onApi = () => test.info().project.name.startsWith('api');
const names = new WeakMap<object, string>();
/** Everyone is somebody else, so tests do not meet in the database. */
function travelerOf(page: Page): string {
  const context = page.context();
  if (!names.has(context)) names.set(context, `traveler-${crypto.randomUUID()}`);
  return names.get(context)!;
}

export const isPhone = (page: Page) => page.viewportSize()!.width < 700;
/** The visible one of a control that exists once per layout. */
export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole('button', { name }).filter({ visible: true }).first();

export async function signIn(page: Page): Promise<void> {
  await page.goto('/trips');
  await button(page, 'Continue with Google').click();
  if (onApi()) {
    await expect(page.getByRole('heading', { name: 'No trips yet' })).toBeVisible();
    await addTrip(page);
    await page.reload();
  }
  await expect(page.getByRole('link', { name: '4 days in Bali' })).toBeVisible();
}

/** The trip that the mock starts with, or something close to it. */
async function addTrip(page: Page): Promise<void> {
  const send = async <T>(path: string, body: object): Promise<T> => {
    const headers = { origin: test.info().project.use.baseURL! };
    const answer = await page.request.post(path, { data: body, headers });
    expect(answer.ok(), await answer.text()).toBe(true);
    return (await answer.json()) as T;
  };
  const trip = await send<TripDocument>('/api/trips', { clientMutationId: 'new', setup: null });
  const apply = (baseVersion: number, ops: TripOp[]) =>
    send<{ status: string; trip: TripDocument }>(`/api/trips/${trip.id}/ops`, {
      clientMutationId: `ops-${baseVersion}`,
      baseVersion,
      ops,
    });
  const dated = await apply(trip.version, [
    {
      type: 'set_meta',
      patch: {
        title: { value: '4 days in Bali' },
        origin: { value: 'Jakarta' },
        destinations: { value: ['Bali'] },
        dates: { value: { startDate: '2027-02-12', endDate: '2027-02-15' } },
        travelers: { value: { adults: 2, children: 0, infants: 0 } },
      },
    },
  ]);
  const stops = [
    ['Coffee in Seminyak', '09:00'],
    ['Tanah Lot temple', '11:00'],
    ['Lunch by the rice fields', '13:30'],
    ['Sunset at the beach', '17:00'],
  ] as const;
  const { status } = await apply(
    dated.trip.version,
    stops.map(([label, startTime], i) => ({
      type: 'add_item',
      itemId: `stop-${i}`,
      dayId: dated.trip.days[0]!.id,
      item: { type: 'activity', label, startTime, durationMin: 60 },
    })),
  );
  expect(status).toBe('applied');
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
