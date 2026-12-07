import { ConfigService } from '@nestjs/config';
import { HealthIndicatorService } from '@nestjs/terminus';
import { CacheService } from './cache/cache.service';
import { RedisHealthIndicator } from './health/redis.health';
import { AppLogger } from './logger/app-logger.service';
import { SmsService } from './sms/sms.service';

const fakeLogger = () => ({
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
});

describe('SmsService', () => {
  const sms = (NODE_ENV: string) => {
    const logger = fakeLogger();
    return {
      logger,
      service: new SmsService(logger as never, new ConfigService({ NODE_ENV })),
    };
  };

  it('outside production, logs the text so flows can be tested', async () => {
    const { service, logger } = sms('development');
    await service.send('09120000000', 'code 123456');
    expect(logger.debug).toHaveBeenCalledWith(
      'SMS to 09120000000: code 123456',
      'SmsService',
    );
  });

  it('in production, never logs the text (it contains the code)', async () => {
    const { service, logger } = sms('production');
    await service.send('09120000000', 'code 123456');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.not.stringContaining('123456'),
      'SmsService',
    );
    expect(logger.debug).not.toHaveBeenCalled();
  });
});

describe('RedisHealthIndicator', () => {
  const indicator = (ping: () => Promise<void>) =>
    new RedisHealthIndicator(
      { ping } as unknown as CacheService,
      new HealthIndicatorService(),
    );

  it('is up when Redis answers', async () => {
    await expect(
      indicator(() => Promise.resolve()).isHealthy('redis'),
    ).resolves.toEqual({
      redis: { status: 'up' },
    });
  });

  it('is down with the reason otherwise', async () => {
    await expect(
      indicator(() => Promise.reject(new Error('ECONNREFUSED'))).isHealthy(
        'redis',
      ),
    ).resolves.toEqual({ redis: { status: 'down', message: 'ECONNREFUSED' } });
    await expect(
      // Deliberately not an Error: the indicator must cope with any rejection.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      indicator(() => Promise.reject('weird')).isHealthy('redis'),
    ).resolves.toEqual({
      redis: { status: 'down', message: 'Redis unreachable' },
    });
  });
});

describe('AppLogger', () => {
  it('forwards every level to Winston with the context', () => {
    const winston = fakeLogger();
    const logger = new AppLogger(winston);
    logger.log('a', 'Ctx');
    logger.warn('b', 'Ctx');
    logger.error('c', 'trace', 'Ctx');
    logger.debug('d', 'Ctx');
    expect(winston.log).toHaveBeenCalledWith('a', 'Ctx');
    expect(winston.warn).toHaveBeenCalledWith('b', 'Ctx');
    expect(winston.error).toHaveBeenCalledWith('c', 'trace', 'Ctx');
    expect(winston.debug).toHaveBeenCalledWith('d', 'Ctx');
  });
});
