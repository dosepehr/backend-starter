import { CacheService } from '@/infrastructure/cache/cache.service';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';

const silentLogger = {
  log: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as unknown as AppLogger;

/**
 * A CacheService on the local Redis, isolated in DB 15 under a per-run
 * prefix. Tests that use it are skipped when Redis is not reachable.
 */
export async function createTestCache(): Promise<CacheService> {
  const cache = new CacheService(
    {
      host: process.env.REDIS_HOST ?? '127.0.0.1',
      port: Number(process.env.REDIS_PORT ?? 6379),
      db: 15,
      keyPrefix: `test:${process.pid}:`,
      defaultTtl: 60,
    },
    silentLogger,
  );
  await cache.onModuleInit();
  return cache;
}

export async function destroyTestCache(cache: CacheService): Promise<void> {
  await cache.delByPattern('*');
  await cache.onModuleDestroy();
}

export { silentLogger };
