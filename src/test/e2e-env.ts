import { config as loadDotenv } from 'dotenv';

/**
 * Environment for e2e tests. Imported for its side effect before AppModule,
 * whose ConfigModule reads process.env when it is first imported.
 *
 * Each Jest worker gets its own MySQL database and Redis key prefix, so test
 * files running in parallel never share data. The real database named in
 * .env is never used.
 */
loadDotenv({ quiet: true });

const worker = process.env.JEST_WORKER_ID ?? '1';

export const E2E_DATABASE = `${process.env.DB_NAME ?? 'app'}_e2e_${worker}`;

Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_NAME: E2E_DATABASE,
  DB_SYNCHRONIZE: 'true',
  REDIS_DB: '14',
  REDIS_KEY_PREFIX: `e2e:${worker}:`,
  TRUST_PROXY: '1',
  SWAGGER_ENABLED: 'false',
  // Tests must not depend on how full the host disk is.
  HEALTH_DISK_THRESHOLD: '0.999',
  CORS_ORIGIN: 'http://allowed.test',
});
