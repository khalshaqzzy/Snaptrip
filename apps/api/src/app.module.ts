import {
  Catch,
  Module,
  type ArgumentsHost,
  type DynamicModule,
  type ExceptionFilter,
  type FactoryProvider,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { Approvals } from './approvals/approvals.js';
import { CallbackController } from './auth/callback.controller.js';
import { GoogleIdentity, IdentityProvider } from './auth/google.js';
import { Sessions } from './auth/sessions.js';
import { SignIn } from './auth/sign-in.js';
import type { Config } from './config.js';
import { openDatabase, type Db } from './core/db.js';
import { notFound } from './core/errors.js';
import { Limits } from './core/limits.js';
import { Log } from './core/log.js';
import { provide, provideValue } from './core/provide.js';
import { HOUR_MS, Runtime } from './core/runtime.js';
import { SweepList, Sweeper } from './core/sweeper.js';
import { Units } from './core/unit.js';
import { HealthController } from './health/health.controller.js';
import { Readiness } from './health/readiness.js';
import { createHandlers } from './http/handlers.js';
import { answerErrors, createApiRouter } from './http/router.js';
import { Intents } from './intents/intents.js';
import { Remixes } from './remix/remixes.js';
import { Agent } from './runs/agent.js';
import { RunLog } from './runs/run-log.js';
import { Runs } from './runs/runs.js';
import { RunStreamController } from './runs/stream.controller.js';
import { NoAgent } from './runs/no-agent.js';
import { Stories } from './stories/stories.js';
import { TripStore } from './trips/trip-store.js';
import { Trips } from './trips/trips.js';

/** Tokens for values that are not classes of ours. */
abstract class AppConfig {}
abstract class Database {}
const config = AppConfig as abstract new () => Config;
const db = Database as unknown as abstract new () => Db;

class DatabaseCloser implements OnApplicationShutdown {
  constructor(private readonly database: Db) {}

  async onApplicationShutdown(): Promise<void> {
    await this.database.destroy();
  }
}

@Catch()
class ApiErrors implements ExceptionFilter {
  constructor(private readonly log: Log) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    // Nest's own errors are only about addresses that do not exist.
    const cause = error instanceof HttpException ? notFound('This address') : error;
    const res = http.getResponse<Response>();
    answerErrors(this.log)(cause, http.getRequest<Request>(), res, () => res.end());
  }
}

const services = (settings: Config): FactoryProvider[] => [
  provideValue(config, settings),
  { provide: db, useFactory: () => openDatabase(settings.databaseUrl) },
  provide(Runtime),
  { provide: Log, useFactory: () => new Log() },
  provide(Limits, Runtime),
  provide(Units, db),
  provide(TripStore, db, Runtime),
  provide(Approvals, db, Units, Runtime, TripStore),
  provide(RunLog, db, Runtime),
  { provide: Agent, useFactory: () => new NoAgent() },
  provide(Runs, db, Units, Runtime, config, Limits, Log, TripStore, Approvals, RunLog, Agent),
  provide(Stories, db, Runtime),
  provide(Trips, db, Units, Runtime, TripStore, Approvals, Runs, Stories),
  provide(Remixes, Units, Runtime, TripStore, Runs, Stories),
  provide(Intents, db, Units, Runtime, Trips, Runs, Stories, Remixes),
  provide(Sessions, db, Runtime, config),
  {
    provide: IdentityProvider,
    inject: [config],
    useFactory: (c: Config) => new GoogleIdentity(c),
  },
  provide(SignIn, db, Units, Runtime, config, Log, IdentityProvider, Sessions, Intents),
  provide(Readiness, db, config, Log),
  {
    provide: SweepList,
    inject: [Sessions, SignIn, Intents],
    useFactory: (sessions: Sessions, signIn: SignIn, intents: Intents) =>
      new SweepList([
        { name: 'sessions', run: () => sessions.sweep() },
        { name: 'sign-ins', run: () => signIn.sweep() },
        { name: 'intents', run: () => intents.sweep() },
      ]),
  },
  provide(Sweeper, Log, SweepList),
  provide(DatabaseCloser, db),
  { provide: APP_FILTER, inject: [Log], useFactory: (log: Log) => new ApiErrors(log) },
];

@Module({})
export class AppModule {
  /** `replaced` stands in for providers of the outside world in tests. */
  static for(settings: Config, replaced: FactoryProvider[] = []): DynamicModule {
    const taken = new Set(replaced.map((p) => p.provide));
    return {
      module: AppModule,
      controllers: [HealthController, CallbackController, RunStreamController],
      providers: [...services(settings).filter((p) => !taken.has(p.provide)), ...replaced],
    };
  }
}

export async function createApp(
  settings: Config,
  replaced: FactoryProvider[] = [],
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.for(settings, replaced), {
    logger: ['error', 'warn'],
    // The router of the registry reads bodies itself, with its own limits.
    bodyParser: false,
    abortOnError: false,
    forceCloseConnections: true,
  });
  // Caddy stands in front; anything else that claims to is not on a private address.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.disable('x-powered-by');
  const signIn = app.get(SignIn);
  const sessions = app.get(Sessions);
  const log = app.get(Log);
  const limits = app.get(Limits);
  const handlers = createHandlers({
    limits,
    intents: app.get(Intents),
    trips: app.get(Trips),
    runs: app.get(Runs),
    approvals: app.get(Approvals),
    stories: app.get(Stories),
    remixes: app.get(Remixes),
  });
  app.use(
    '/api',
    createApiRouter({
      config: settings,
      sessions,
      limits,
      log,
      handlers: {
        ...handlers,
        session: {
          get: (_input, caller) => caller.session,
          signIn: (input, caller) => {
            limits.take(`sign-in:${caller.limitKey}`, { max: 200, perMs: HOUR_MS });
            return signIn.leave(input, caller.req, caller.res);
          },
          signOut: async (_input, caller) => {
            await sessions.end(caller.req.headers.cookie, caller.res);
            signIn.forget(caller.res);
            return {};
          },
        },
      },
    }),
  );
  return app;
}
