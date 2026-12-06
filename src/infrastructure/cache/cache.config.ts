import { ConfigService } from '@nestjs/config';

export interface RedisConfig {
  host: string;
  port: number;
  password?: string;
  db: number;
  keyPrefix: string;
  defaultTtl: number;
}

export const REDIS_CONFIG = Symbol('REDIS_CONFIG');

export const createRedisConfig = (config: ConfigService): RedisConfig => ({
  host: config.getOrThrow<string>('REDIS_HOST'),
  port: config.getOrThrow<number>('REDIS_PORT'),
  password: config.get<string>('REDIS_PASSWORD'),
  db: config.getOrThrow<number>('REDIS_DB'),
  keyPrefix: config.getOrThrow<string>('REDIS_KEY_PREFIX'),
  defaultTtl: config.getOrThrow<number>('REDIS_DEFAULT_TTL'),
});
