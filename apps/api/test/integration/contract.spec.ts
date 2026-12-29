import { afterAll, beforeAll } from 'vitest';
import { describeProviderContract } from '../../../web/test/contract/providerContract.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { fakeChatModel } from '../support/chat-model.js';
import { fakeGoogleMaps } from '../support/google-maps.js';
import { itinerary, kiwiFares } from '../support/kiwi.js';
import { contractAgent } from '../support/scripts.js';
import { seed } from '../support/seed.js';
import { startServer, type TestServer } from '../support/server.js';

let database: TestDatabase;
let server: TestServer;
beforeAll(async () => {
  database = await createTestDatabase();
  server = await startServer(database, {
    env: { GOOGLE_CLOUD_PROJECT: 'test-project', GOOGLE_MAPS_SERVER_API_KEY: 'another-test-key' },
  });
  server.agent.script = contractAgent;
  fakeGoogleMaps(server.web, {
    'place-1': { lat: -8.51, lng: 115.26 },
    'place-2': { lat: -8.45, lng: 115.3 },
  });
  server.web.on('kiwi', () => kiwiFares(itinerary(2_400_000), itinerary(2_900_000, 'GA408')));
  fakeChatModel(server.web, {
    text: JSON.stringify({
      stays: [
        { name: 'Inn', area: 'Ubud', nightly_min_idr: 300_000, nightly_max_idr: 400_000 },
        { name: 'Villa', area: 'Ubud', nightly_min_idr: 900_000, nightly_max_idr: 1_200_000 },
      ],
    }),
  });
  server.reader.reply = async ({ parts }) => {
    if (parts.some((part) => 'mimeType' in part && part.mimeType === 'application/pdf')) {
      return { text: JSON.stringify({ bookings: [ROUND_TRIP] }) };
    }
    // The page sees "checking" before it sees the result.
    await new Promise((resolve) => setTimeout(resolve, 200));
    return { text: JSON.stringify({ problem: 'none', photo: null }) };
  };
});
afterAll(async () => {
  await server.close();
  await database.drop();
});

const segment = (from: string, to: string, date: string, number: string) => ({
  from,
  to,
  depart_date: date,
  depart_time: '09:10',
  arrive_date: date,
  arrive_time: '12:05',
  carrier: 'Sample Air',
  number,
  page: 1,
});
const ROUND_TRIP = {
  category: 'flight',
  provider: 'Sample Air',
  confirmation_code: 'SAMPLE',
  total: 3_450_000,
  currency: 'IDR',
  payment_status: 'paid',
  passengers: 2,
  segments: [
    segment('CGK', 'DPS', '2027-02-12', 'SA101'),
    segment('DPS', 'CGK', '2027-02-15', 'SA102'),
  ],
  stay: null,
  confidence: 0.95,
  unsure: [],
};

describeProviderContract('HTTP and PostgreSQL', async () => {
  await database.empty();
  await seed(database, server);
  const browser = server.browser();
  return {
    provider: browser.provider,
    completeSignIn: (redirectUrl, userId) => browser.comeBack(redirectUrl, userId),
    // The server has a clock of its own, and what it waits for answers in a moment.
    advance: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 400))),
    dispose: async () => undefined,
  };
});
