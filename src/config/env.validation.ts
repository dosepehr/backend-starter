import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const flag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');
const optionalString = z
  .string()
  .optional()
  .transform((value) => value || undefined);

/**
 * Every environment variable the app reads, validated at startup by
 * ConfigModule. Read values with `config.get('KEY', { infer: true })` on a
 * `ConfigService<Env, true>` to get the parsed, typed value.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: port.default(3000),
  /** Express "trust proxy" hops; 1 behind a single reverse proxy so req.ip is the client. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Comma-separated allowed origins, or `*` for any origin (without credentials). */
  CORS_ORIGIN: z.string().min(1),
  SWAGGER_ENABLED: flag.default(true),
  /** /health reports the disk as down above this used fraction (0–1). */
  HEALTH_DISK_THRESHOLD: z.coerce.number().gt(0).max(1).default(0.9),

  DB_HOST: z.string().min(1),
  DB_PORT: port.default(3306),
  DB_USERNAME: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
  /** Auto-sync the schema from entities. Never enable against production data. */
  DB_SYNCHRONIZE: flag.default(false),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ADMIN_SESSION_SECRET: z
    .string()
    .min(32, 'ADMIN_SESSION_SECRET must be at least 32 characters'),

  REDIS_HOST: z.string().min(1).default('localhost'),
  REDIS_PORT: port.default(6379),
  REDIS_PASSWORD: optionalString,
  REDIS_DB: z.coerce.number().int().min(0).default(0),
  REDIS_KEY_PREFIX: z.string().default('app:'),
  REDIS_DEFAULT_TTL: z.coerce.number().int().min(0).default(300),
});

export type Env = z.infer<typeof envSchema>;
