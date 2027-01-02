import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

loadEnv({ quiet: true });

const flag = z.enum(['true', 'false']).default('false').transform((value) => value === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    DATABASE_URL: z.string().min(1),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).default(10),
    REDIS_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    WEBHOOK_SECRET: z.string().min(32),
    SMTP_URL: z.string().min(1),
    MAIL_FROM: z.string().min(1),
    PUBLIC_URL: z.url(),
    WEBHOOK_URL: z.url(),
    TRUST_PROXY: z.string().default(''),
    INLINE_WORKER: flag,
    RATE_LIMITS: z.enum(['on', 'off']).default('on'),
    ALLOW_MOCK_PAYMENTS: flag,
    TMDB_TOKEN: z.string().trim().default(''),
    TMDB_REGION: z.string().regex(/^[A-Z]{2}$/, 'must be a two-letter country code such as US').default('US'),
    PICTURES_DIR: z.string().min(1).default('.cache/pictures'),
    AUTO_SCHEDULE: flag,
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    const refuse = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (env.RATE_LIMITS === 'off') refuse('RATE_LIMITS', 'must be on in production');
    if (!env.ALLOW_MOCK_PAYMENTS) {
      refuse('ALLOW_MOCK_PAYMENTS', 'only the mock payment provider exists; set to true to run a demo that takes no money');
    }
    for (const name of ['JWT_SECRET', 'WEBHOOK_SECRET'] as const) {
      if (env[name].includes('change-me')) refuse(name, 'still has its example value');
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names and reasons only, never the values.
  throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
}

export const config = parsed.data;
