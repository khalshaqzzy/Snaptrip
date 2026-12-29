import { Runtime } from '../../src/core/runtime.js';
import { createTestDatabase } from '../support/database.js';
import { seed } from '../support/seed.js';
import { startServer } from '../support/server.js';
import { playKoper } from './koper.js';
import { playProviders, readsAnything } from './world.js';

/** The browser has the real time, so the server has it too. Only waiting is shorter. */
class ShortWaits extends Runtime {
  override pause(ms: number, signal?: AbortSignal): Promise<void> {
    return super.pause(Math.min(ms, 200), signal);
  }
}

/** The real API for journeys in a browser: only the services outside of Snaptrip are replaced. */
export async function serve(port: number, origin: string): Promise<() => Promise<void>> {
  const database = await createTestDatabase();
  const server = await startServer(database, {
    koper: true,
    runtime: new ShortWaits(),
    port,
    env: {
      APP_ORIGIN: origin,
      GOOGLE_CLOUD_PROJECT: 'test-project',
      GOOGLE_MAPS_SERVER_API_KEY: 'another-test-key',
      RUNS_PER_HOUR: '1000',
      AI_DAILY_LIMIT_USD: '1000',
    },
  });
  playProviders(server.web);
  playKoper(server.web);
  server.reader.reply = readsAnything;
  await seed(database, server);
  return async () => {
    await server.close();
    await database.drop();
  };
}
