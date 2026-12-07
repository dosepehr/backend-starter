// Must stay the first import: it sets process.env before AppModule loads.
import { E2E_DATABASE } from './e2e-env';

// AdminJS is ESM-only and deadlocks Jest's module loader, so e2e runs
// replace the panel with an empty module. Its own logic (access checks,
// audit wrapper) has unit tests in src/infrastructure/admin.
jest.mock('@/infrastructure/admin/admin.module', () => {
  const { Module } =
    jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common');
  class AdminModule {}
  Module({})(AdminModule);
  return { AdminModule, ADMIN_ROOT_PATH: '/admin' };
});
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createConnection } from 'mysql2/promise';
import { DataSource } from 'typeorm';
import { AppModule } from '@/app.module';
import { configureApp } from '@/app.setup';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { createHttpClient, HttpClient } from './http-client';

export interface E2eApp {
  app: NestExpressApplication;
  http: HttpClient;
  /** Server root (no /api/v1), for non-API paths such as /uploads. */
  origin: string;
  dataSource: DataSource;
  close: () => Promise<void>;
}

/**
 * Boots the real AppModule, configured like main.ts, against a throwaway
 * MySQL database (see e2e-env.ts) and Redis DB 14. Both are emptied at start;
 * the database is dropped and the Redis keys flushed on close.
 */
export async function createE2eApp(): Promise<E2eApp> {
  await runSql(`CREATE DATABASE IF NOT EXISTS \`${E2E_DATABASE}\``);

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  });
  configureApp(app);
  await app.listen(0, '127.0.0.1');

  const dataSource = app.get(DataSource);
  await dataSource.synchronize(true);
  const cache = app.get(CacheService);
  await cache.delByPattern('*');

  const { port } = app.getHttpServer().address() as { port: number };
  return {
    app,
    dataSource,
    origin: `http://127.0.0.1:${port}`,
    http: createHttpClient(`http://127.0.0.1:${port}/api/v1`),
    close: async () => {
      await cache.delByPattern('*');
      await app.close();
      await runSql(`DROP DATABASE IF EXISTS \`${E2E_DATABASE}\``);
    },
  };
}

async function runSql(sql: string): Promise<void> {
  const connection = await createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  try {
    await connection.query(sql);
  } finally {
    await connection.end();
  }
}
