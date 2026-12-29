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
import express, { type Request, type Response } from 'express';
import { History } from './agent/history.js';
import { Koper } from './agent/koper.js';
import { Stays } from './agent/stays.js';
import { ChatModel } from './ai/chat-model.js';
import { CloudAuth, GoogleCloudAuth } from './ai/cloud-auth.js';
import { Reader, ModelReader } from './ai/reader.js';
import { Research } from './agent/research.js';
import { Spend } from './ai/spend.js';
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
import { Usage } from './core/usage.js';
import { Web } from './core/web.js';
import { HealthController } from './health/health.controller.js';
import { Readiness } from './health/readiness.js';
import { createHandlers } from './http/handlers.js';
import { answerErrors, createApiRouter } from './http/router.js';
import { Feed } from './feed/feed.js';
import { Handoff } from './handoff/handoff.js';
import { Flights } from './kiwi/flights.js';
import { Kiwi } from './kiwi/kiwi.js';
import { GoogleMaps } from './maps/google-maps.js';
import { LiveContexts } from './maps/live-contexts.js';
import { Places } from './maps/places.js';
import { Routes } from './maps/routes.js';
import { Intents } from './intents/intents.js';
import { PrivateFiles, type Shelf } from './media/files.js';
import { PhotoController } from './media/photo.controller.js';
import { Photos } from './media/photos.js';
import { PublicFiles } from './media/public-files.js';
import { Proofs } from './proofs/proofs.js';
import { Publications } from './publish/publications.js';
import { Remixes } from './remix/remixes.js';
import { Agent } from './runs/agent.js';
import { RideTimes } from './runs/ride-times.js';
import { RunLog } from './runs/run-log.js';
import { Runs } from './runs/runs.js';
import { RunStreamController } from './runs/stream.controller.js';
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

const knownFiles =
  (database: Db) =>
  async (shelf: Shelf, tripId: string): Promise<Set<string>> => {
    const table = shelf === 'proofs' ? 'booking_documents' : 'draft_photos';
    const rows = await database
      .selectFrom(table)
      .select('id')
      .where('trip_id', '=', tripId)
      .execute();
    return new Set(rows.map((row) => row.id));
  };

const services = (settings: Config): FactoryProvider[] => [
  provideValue(config, settings),
  { provide: db, useFactory: () => openDatabase(settings.databaseUrl) },
  provide(Runtime),
  { provide: Log, useFactory: () => new Log() },
  provide(Limits, Runtime),
  provide(Units, db),
  provide(TripStore, db, Runtime),
  provide(Approvals, db, Units, Runtime, TripStore),
  provide(Web),
  provide(Usage, db, Runtime),
  provide(Kiwi, Web, config),
  provide(Flights, db, Units, Runtime, Log, TripStore, Kiwi),
  provide(Handoff, db, Units, Runtime, config, TripStore),
  provide(GoogleMaps, Web, config, Usage, Log),
  provide(Places, db, Runtime, GoogleMaps),
  provide(Routes, Runtime, GoogleMaps, Log),
  provide(LiveContexts, Runtime, Limits, Places, Routes),
  provide(RunLog, db, Runtime),
  provide(Spend, db, Runtime, config),
  { provide: CloudAuth, useFactory: () => new GoogleCloudAuth() },
  provide(ChatModel, Web, CloudAuth, config, Runtime, Log, Spend),
  provide(Research, ChatModel, config),
  {
    provide: Reader,
    inject: [ChatModel, config],
    useFactory: (model: ChatModel, c: Config) => new ModelReader(model, c),
  },
  provide(History, db),
  provide(Stays, config, Runtime, TripStore, ChatModel, Places),
  {
    provide: Agent,
    inject: [config, ChatModel, History, Runtime, Log, Flights, LiveContexts, Places, Research],
    useFactory: (
      c: Config,
      model: ChatModel,
      history: History,
      runtime: Runtime,
      log: Log,
      flights: Flights,
      live: LiveContexts,
      places: Places,
      research: Research,
    ) => new Koper(c, model, history, { runtime, log, flights, live, places, research }),
  },
  {
    provide: PublicFiles,
    inject: [config],
    useFactory: (c: Config) => new PublicFiles(c.publicDir),
  },
  provide(Stories, db, Units, Runtime, Log, TripStore, PublicFiles),
  provide(Feed, db),
  provide(
    Runs,
    db,
    Units,
    Runtime,
    config,
    Limits,
    Log,
    TripStore,
    Approvals,
    RunLog,
    Agent,
    Stories,
  ),
  provide(RideTimes, db, Runtime, LiveContexts),
  {
    provide: PrivateFiles,
    inject: [config],
    useFactory: (c: Config) => new PrivateFiles(c.privateDir),
  },
  provide(Photos, db, Units, Runtime, TripStore, PrivateFiles),
  provide(Proofs, db, Units, Runtime, Log, TripStore, PrivateFiles, Reader, Places),
  provide(
    Publications,
    db,
    Units,
    Runtime,
    Log,
    TripStore,
    Photos,
    LiveContexts,
    PrivateFiles,
    PublicFiles,
    Reader,
    Spend,
    config,
  ),
  provide(Trips, db, Units, Runtime, TripStore, Approvals, Runs, Stories, PrivateFiles, Log),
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
    inject: [
      Sessions,
      SignIn,
      Intents,
      Flights,
      Places,
      Proofs,
      Photos,
      PrivateFiles,
      PublicFiles,
      Stories,
      Publications,
      Runs,
      db,
    ],
    useFactory: (
      sessions: Sessions,
      signIn: SignIn,
      intents: Intents,
      flights: Flights,
      places: Places,
      proofs: Proofs,
      photos: Photos,
      files: PrivateFiles,
      publicFiles: PublicFiles,
      stories: Stories,
      publications: Publications,
      runs: Runs,
      database: Db,
    ) =>
      new SweepList([
        { name: 'sessions', run: () => sessions.sweep() },
        { name: 'sign-ins', run: () => signIn.sweep() },
        { name: 'intents', run: () => intents.sweep() },
        { name: 'fares', run: () => flights.sweep() },
        { name: 'coordinates', run: () => places.sweep() },
        { name: 'booking files', run: () => proofs.sweep() },
        { name: 'photos', run: () => photos.sweep() },
        { name: 'files without a row', run: () => files.sweep(knownFiles(database)) },
        { name: 'public photos', run: () => publicFiles.sweep((slugs) => stories.open(slugs)) },
        { name: 'conversations', run: () => runs.sweep() },
        { name: 'publishing', run: () => publications.resume() },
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
      controllers: [HealthController, CallbackController, RunStreamController, PhotoController],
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
    rideTimes: app.get(RideTimes),
    approvals: app.get(Approvals),
    stories: app.get(Stories),
    publications: app.get(Publications),
    remixes: app.get(Remixes),
    feed: app.get(Feed),
    store: app.get(TripStore),
    flights: app.get(Flights),
    handoff: app.get(Handoff),
    live: app.get(LiveContexts),
    places: app.get(Places),
    stays: app.get(Stays),
    proofs: app.get(Proofs),
    photos: app.get(Photos),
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
  // In production Caddy serves these, and this process is not asked.
  if (!settings.production) {
    app.use(
      '/uploads',
      express.static(settings.publicDir, { index: false, cacheControl: false, redirect: false }),
    );
  }
  return app;
}
