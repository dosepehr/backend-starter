import { HttpStatus, UnauthorizedException } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { SmsService } from '@/infrastructure/sms/sms.service';
import { createTestCache, destroyTestCache } from '@/test/redis-cache';
import { OTP } from '../auth.constants';
import { OtpService } from './otp.service';

describe('OtpService (Redis)', () => {
  let cache: CacheService;
  let otp: OtpService;
  const sms = { send: jest.fn().mockResolvedValue(undefined) };
  let mobile = '';

  beforeAll(async () => {
    cache = await createTestCache();
    otp = new OtpService(cache, sms as unknown as SmsService);
  });

  afterAll(() => destroyTestCache(cache));

  beforeEach(() => {
    // A fresh mobile per test keeps rate-limit counters independent.
    mobile = `09${Math.floor(Math.random() * 1e9)
      .toString()
      .padStart(9, '0')}`;
  });

  it('sends a 6-digit code by SMS', async () => {
    const code = await otp.send('login', mobile);
    expect(code).toMatch(/^\d{6}$/);
    expect(sms.send).toHaveBeenCalledWith(
      mobile,
      expect.stringContaining(code),
    );
  });

  it('accepts the right code once, then consumes it', async () => {
    const code = await otp.send('login', mobile);
    await expect(otp.verify('login', mobile, code)).resolves.toBeUndefined();
    await expect(otp.verify('login', mobile, code)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('keeps purposes apart', async () => {
    const code = await otp.send('login', mobile);
    await expect(otp.verify('reset', mobile, code)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('burns the code after too many wrong guesses', async () => {
    const code = await otp.send('signup', mobile);
    const wrong = code === '111111' ? '222222' : '111111';

    for (let i = 0; i < OTP.maxVerifyAttempts; i++) {
      await expect(otp.verify('signup', mobile, wrong)).rejects.toThrow(
        UnauthorizedException,
      );
    }
    const burned = otp.verify('signup', mobile, code);
    await expect(burned).rejects.toThrow(HttpException);
    await burned.catch((error: HttpException) => {
      expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(error.errorCode).toBe('OTP_TOO_MANY_ATTEMPTS');
    });

    // The correct code no longer works either.
    await expect(otp.verify('signup', mobile, code)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('limits how many codes one mobile can receive', async () => {
    for (let i = 0; i < OTP.sendLimit; i++) await otp.send('login', mobile);
    await expect(otp.send('login', mobile)).rejects.toMatchObject({
      errorCode: 'OTP_RATE_LIMITED',
    });
  });
});
