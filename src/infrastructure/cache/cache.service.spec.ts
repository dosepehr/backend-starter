import Redis from 'ioredis';
import { createTestCache, destroyTestCache } from '@/test/redis-cache';
import { CacheService } from './cache.service';

describe('CacheService (Redis)', () => {
  let cache: CacheService;
  beforeAll(async () => (cache = await createTestCache()));
  afterAll(() => destroyTestCache(cache));

  const client = () => Reflect.get(cache, 'client') as Redis;

  it('round-trips JSON values and returns null for missing keys', async () => {
    await cache.set('obj', { a: 1, list: [true] });
    await expect(cache.get('obj')).resolves.toEqual({ a: 1, list: [true] });
    await expect(cache.get('missing')).resolves.toBeNull();
  });

  it('returns raw strings that are not JSON as they are', async () => {
    await client().set('raw', 'not-json');
    await expect(cache.get('raw')).resolves.toBe('not-json');
  });

  it('uses the default TTL, an explicit one, or none with 0', async () => {
    await cache.set('default', 1);
    await cache.set('explicit', 1, 5);
    await cache.set('forever', 1, 0);
    await expect(cache.ttl('default')).resolves.toBeGreaterThan(5);
    await expect(cache.ttl('explicit')).resolves.toBeLessThanOrEqual(5);
    await expect(cache.ttl('forever')).resolves.toBe(-1);
    await expect(cache.ttl('missing')).resolves.toBe(-2);
  });

  it('getMany keeps order and fills gaps with null', async () => {
    await cache.set('m1', 'one');
    await cache.set('m2', 'two');
    await expect(cache.getMany(['m1', 'nope', 'm2'])).resolves.toEqual([
      'one',
      null,
      'two',
    ]);
    await expect(cache.getMany([])).resolves.toEqual([]);
  });

  it('del reports how many keys existed; exists/expire work', async () => {
    await cache.set('d1', 1);
    await expect(cache.exists('d1')).resolves.toBe(true);
    await cache.expire('d1', 100);
    await expect(cache.ttl('d1')).resolves.toBeLessThanOrEqual(100);
    await expect(cache.del('d1', 'never')).resolves.toBe(1);
    await expect(cache.del()).resolves.toBe(0);
    await expect(cache.exists('d1')).resolves.toBe(false);
  });

  it('increment counts atomically in a fixed window', async () => {
    const values = await Promise.all(
      Array.from({ length: 5 }, () => cache.increment('ctr', 60)),
    );
    expect(values.sort()).toEqual([1, 2, 3, 4, 5]);
    const ttlBefore = await cache.ttl('ctr');
    await cache.increment('ctr', 600);
    // The window is set once, not extended by later increments.
    await expect(cache.ttl('ctr')).resolves.toBeLessThanOrEqual(ttlBefore);
  });

  describe('replaceIf', () => {
    it('replaces only when the field still has the expected value', async () => {
      await cache.set('s', { secret: 'a', n: 1 }, 60);
      await expect(
        cache.replaceIf('s', 'secret', 'b', { secret: 'x' }, 60),
      ).resolves.toBe(false);
      await expect(cache.get('s')).resolves.toEqual({ secret: 'a', n: 1 });

      await expect(
        cache.replaceIf('s', 'secret', 'a', { secret: 'c', n: 2 }, 30),
      ).resolves.toBe(true);
      await expect(cache.get('s')).resolves.toEqual({ secret: 'c', n: 2 });
      await expect(cache.ttl('s')).resolves.toBeLessThanOrEqual(30);
    });

    it('lets exactly one of many concurrent swaps win', async () => {
      await cache.set('race', { secret: 'v0' }, 60);
      const wins = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          cache.replaceIf('race', 'secret', 'v0', { secret: `v${i + 1}` }, 60),
        ),
      );
      expect(wins.filter(Boolean)).toHaveLength(1);
    });

    it('returns false for a missing key', async () => {
      await expect(
        cache.replaceIf('gone', 'secret', 'a', {}, 60),
      ).resolves.toBe(false);
    });
  });

  it('getOrSet computes once, then serves the cached value', async () => {
    const factory = jest.fn().mockResolvedValue({ fresh: true });
    await expect(cache.getOrSet('gos', factory, 60)).resolves.toEqual({
      fresh: true,
    });
    await expect(cache.getOrSet('gos', factory, 60)).resolves.toEqual({
      fresh: true,
    });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('delByPattern deletes only matching keys under this prefix', async () => {
    await cache.set('products:1', 1);
    await cache.set('products:2', 1);
    await cache.set('orders:1', 1);
    await expect(cache.delByPattern('products:*')).resolves.toBe(2);
    await expect(cache.exists('orders:1')).resolves.toBe(true);
  });

  it('sorted sets: add, score, range by rank, remove, count', async () => {
    await cache.zAdd('z', 3, 'c');
    await cache.zAdd('z', 1, 'a');
    await cache.zAdd('z', 2, 'b');
    await expect(cache.zRange('z')).resolves.toEqual(['a', 'b', 'c']);
    await expect(cache.zRange('z', 0, 0)).resolves.toEqual(['a']);
    await expect(cache.zScore('z', 'b')).resolves.toBe(2);
    await expect(cache.zScore('z', 'nope')).resolves.toBeNull();
    await cache.zRem('z', 'a');
    await cache.zRem('z');
    await expect(cache.zCard('z')).resolves.toBe(2);
  });

  it('ping succeeds against a live server', async () => {
    await expect(cache.ping()).resolves.toBeUndefined();
  });

  it('logs Redis connection errors', () => {
    const error = jest.spyOn(
      Reflect.get(cache, 'logger') as { error: () => void },
      'error',
    );
    client().emit('error', new Error('connection reset'));
    expect(error).toHaveBeenCalledWith(
      'Redis error: connection reset',
      expect.any(String),
      'CacheService',
    );
  });

  it('ping fails on an unexpected reply', async () => {
    jest.spyOn(client(), 'ping').mockResolvedValueOnce('NOPE');
    await expect(cache.ping()).rejects.toThrow(
      'Unexpected ping response: NOPE',
    );
  });
});
