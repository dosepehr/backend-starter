import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import Redis from 'ioredis';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';
import { REDIS_CONFIG, type RedisConfig } from './cache.config';

// KEYS[1] = key; ARGV = field, expected value, new JSON, ttl seconds.
const REPLACE_IF_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
if cjson.decode(raw)[ARGV[1]] ~= ARGV[2] then return 0 end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return 1
`;

/**
 * Thin JSON-aware wrapper around Redis. Every key is automatically prefixed
 * with REDIS_KEY_PREFIX; callers always pass unprefixed keys. TTLs are seconds.
 */
@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  constructor(
    @Inject(REDIS_CONFIG) private readonly config: RedisConfig,
    private readonly logger: AppLogger,
  ) {}

  // Lifecycle

  async onModuleInit(): Promise<void> {
    this.client = new Redis({
      host: this.config.host,
      port: this.config.port,
      password: this.config.password,
      db: this.config.db,
      keyPrefix: this.config.keyPrefix,
      lazyConnect: true,
    });

    this.client.on('connect', () =>
      this.logger.log('Redis connection established', CacheService.name),
    );
    this.client.on('error', (err: Error) =>
      this.logger.error(
        `Redis error: ${err.message}`,
        err.stack,
        CacheService.name,
      ),
    );

    await this.client.connect();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client?.status !== 'ready') return;
    await this.client.quit();
    this.logger.log('Redis connection closed', CacheService.name);
  }

  async ping(): Promise<void> {
    const result: string = await this.client.ping();
    if (result !== 'PONG') {
      throw new Error(`Unexpected ping response: ${result}`);
    }
  }

  // Key/value

  /** Returns the stored value, or null when the key does not exist. */
  async get<T>(key: string): Promise<T | null> {
    return this.parse<T>(await this.client.get(key));
  }

  /** Like `get` for many keys; missing keys come back as null, in order. */
  async getMany<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) return [];
    const values = await this.client.mget(...keys);
    return values.map((value) => this.parse<T>(value));
  }

  /** Stores a JSON-serialisable value. `ttl` defaults to REDIS_DEFAULT_TTL; 0 means no expiry. */
  async set(key: string, value: unknown, ttl?: number): Promise<void> {
    const serialized = JSON.stringify(value);
    const expiry = ttl ?? this.config.defaultTtl;

    if (expiry > 0) {
      await this.client.set(key, serialized, 'EX', expiry);
    } else {
      await this.client.set(key, serialized);
    }
  }

  /** Deletes keys and returns how many existed. */
  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.client.del(...keys);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) > 0;
  }

  async expire(key: string, ttl: number): Promise<void> {
    await this.client.expire(key, ttl);
  }

  /** Remaining TTL in seconds: -1 = no expiry, -2 = key not found. */
  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  /**
   * Atomically increments a counter and returns the new value. The TTL is
   * set only when the counter is created, so the window is fixed, not sliding.
   */
  async increment(key: string, ttl: number): Promise<number> {
    const results = await this.client
      .multi()
      .set(key, 0, 'EX', ttl, 'NX')
      .incr(key)
      .exec();

    const [error, value] = results?.[1] ?? [];
    if (error) throw error;
    return Number(value);
  }

  /**
   * Atomically replaces a stored JSON object, but only if its `field` still
   * equals `expected`. Returns false (and writes nothing) otherwise. Lets
   * concurrent requests race safely: exactly one of them wins.
   */
  async replaceIf(
    key: string,
    field: string,
    expected: string,
    value: unknown,
    ttl: number,
  ): Promise<boolean> {
    const replaced = await this.client.eval(
      REPLACE_IF_SCRIPT,
      1,
      key,
      field,
      expected,
      JSON.stringify(value),
      ttl,
    );
    return replaced === 1;
  }

  /** Returns the cached value, or computes, caches and returns it. */
  async getOrSet<T>(
    key: string,
    factory: () => Promise<T>,
    ttl?: number,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) return cached;

    const fresh = await factory();
    await this.set(key, fresh, ttl);
    return fresh;
  }

  /** Deletes every key matching a glob (e.g. `products:*`) using non-blocking SCAN. */
  async delByPattern(pattern: string): Promise<number> {
    const keys = await this.scanKeys(pattern);
    await this.del(...keys);
    return keys.length;
  }

  // Sorted sets

  async zAdd(key: string, score: number, member: string): Promise<void> {
    await this.client.zadd(key, score, member);
  }

  async zRem(key: string, ...members: string[]): Promise<void> {
    if (members.length === 0) return;
    await this.client.zrem(key, ...members);
  }

  /** Members by rank, lowest score first. `stop = -1` means "to the end". */
  async zRange(key: string, start = 0, stop = -1): Promise<string[]> {
    return this.client.zrange(key, start, stop);
  }

  async zScore(key: string, member: string): Promise<number | null> {
    const score = await this.client.zscore(key, member);
    return score === null ? null : Number(score);
  }

  async zCard(key: string): Promise<number> {
    return this.client.zcard(key);
  }

  // Internal helpers

  private parse<T>(raw: string | null): T | null {
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as T;
    }
  }

  private async scanKeys(pattern: string): Promise<string[]> {
    // SCAN does not apply ioredis' keyPrefix, so add it to the pattern and
    // strip it from the results (del() adds it back).
    const { keyPrefix } = this.config;
    const keys: string[] = [];
    let cursor = '0';

    do {
      const [next, batch] = await this.client.scan(
        cursor,
        'MATCH',
        `${keyPrefix}${pattern}`,
        'COUNT',
        100,
      );
      cursor = next;
      keys.push(...batch.map((key) => key.slice(keyPrefix.length)));
    } while (cursor !== '0');

    return keys;
  }
}
