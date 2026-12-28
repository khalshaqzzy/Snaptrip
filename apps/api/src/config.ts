import { z } from 'zod';

const secret = z.string().min(32, 'must have at least 32 characters');
const count = (fallback: number) => z.coerce.number().int().min(0).default(fallback);
/** An empty line in .env means "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(3000),
  RELEASE_SHA: z.string().default('dev'),
  DATABASE_URL: z.string().default('postgres://snaptrip:snaptrip@127.0.0.1:54329/snaptrip'),
  /** Where the browser reaches the web app and, on the same origin, this API. */
  APP_ORIGIN: z.url().default('http://localhost:5173'),
  SESSION_SECRET: optional(secret),
  OPERATOR_EMAILS: z.string().default(''),
  UPLOADS_PRIVATE_DIR: z.string().default('.data/uploads_private'),
  UPLOADS_PUBLIC_DIR: z.string().default('.data/uploads_public'),

  GOOGLE_OAUTH_CLIENT_ID: z.string().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().default(''),
  GOOGLE_OAUTH_REDIRECT_URI: optional(z.url()),

  DEEPSEEK_API_KEY: z.string().default(''),
  DEEPSEEK_BASE_URL: optional(z.url()),
  DEEPSEEK_MODEL: optional(z.string()),
  DEEPSEEK_REASONING_EFFORT: optional(z.enum(['none', 'low', 'high', 'max'])),

  GOOGLE_CLOUD_PROJECT: z.string().default(''),
  GOOGLE_CLOUD_LOCATION: optional(z.string()),
  VERTEX_MODEL_FAST: optional(z.string()),
  GOOGLE_MAPS_SERVER_API_KEY: z.string().default(''),

  KIWI_MCP_URL: optional(z.url()),
  /** Turned on once someone checked the search links of the booking sites by hand. */
  OTA_PREFILLED_LINKS: z.stringbool().default(false),

  AI_DAILY_LIMIT_USD: z.coerce.number().min(0).default(3),
  RUNS_PER_HOUR: count(40),
});

export type Config = ReturnType<typeof readConfig>;

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Names and rules only. A value could be a secret.
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === 'production';
  if (production && !e.SESSION_SECRET) {
    throw new Error('Invalid configuration\nSESSION_SECRET: is required in production');
  }
  const origin = new URL(e.APP_ORIGIN).origin;
  return {
    production,
    host: e.HOST,
    port: e.PORT,
    release: e.RELEASE_SHA,
    databaseUrl: e.DATABASE_URL,
    origin,
    /** Development only: sign-ins then end with each restart. */
    sessionSecret: e.SESSION_SECRET ?? crypto.randomUUID() + crypto.randomUUID(),
    operatorEmails: e.OPERATOR_EMAILS.split(',').flatMap((s) => s.trim().toLowerCase() || []),
    privateDir: e.UPLOADS_PRIVATE_DIR,
    publicDir: e.UPLOADS_PUBLIC_DIR,
    oauth: {
      clientId: e.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: e.GOOGLE_OAUTH_CLIENT_SECRET,
      redirectUri: e.GOOGLE_OAUTH_REDIRECT_URI ?? `${origin}/api/auth/google/callback`,
    },
    deepseek: {
      apiKey: e.DEEPSEEK_API_KEY,
      baseUrl: e.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com',
      model: e.DEEPSEEK_MODEL ?? 'deepseek-flash',
      effort: e.DEEPSEEK_REASONING_EFFORT ?? ('low' as const),
    },
    vertex: {
      project: e.GOOGLE_CLOUD_PROJECT,
      location: e.GOOGLE_CLOUD_LOCATION ?? 'global',
      model: e.VERTEX_MODEL_FAST ?? 'gemini-3.5-flash-lite',
    },
    mapsKey: e.GOOGLE_MAPS_SERVER_API_KEY,
    kiwiUrl: e.KIWI_MCP_URL ?? 'https://mcp.kiwi.com',
    prefilledOtaLinks: e.OTA_PREFILLED_LINKS,
    limits: { aiDailyUsd: e.AI_DAILY_LIMIT_USD, runsPerHour: e.RUNS_PER_HOUR },
  };
}
