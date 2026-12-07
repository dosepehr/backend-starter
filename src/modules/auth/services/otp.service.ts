import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { ErrorCode } from '@/common/exceptions/error-code.enum';
import { TooManyRequestsException } from '@/common/exceptions/too-many-requests.exception';
import { safeEqual } from '@/common/utils/hash';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { SmsService } from '@/infrastructure/sms/sms.service';
import { OTP } from '../auth.constants';

export type OtpPurpose = 'login' | 'signup' | 'reset';

const codeKey = (purpose: OtpPurpose, mobile: string) =>
  `otp:${purpose}:${mobile}`;
const attemptsKey = (purpose: OtpPurpose, mobile: string) =>
  `otp:attempts:${purpose}:${mobile}`;
const sentKey = (mobile: string) => `otp:sent:${mobile}`;

/** One-time codes sent by SMS, rate limited per mobile and per code. */
@Injectable()
export class OtpService {
  constructor(
    private readonly cache: CacheService,
    private readonly sms: SmsService,
  ) {}

  /** Creates, stores and sends a code; replaces any earlier code for the same purpose. */
  async send(purpose: OtpPurpose, mobile: string): Promise<string> {
    const sentCount = await this.cache.increment(
      sentKey(mobile),
      OTP.sendWindow,
    );
    if (sentCount > OTP.sendLimit) {
      throw new TooManyRequestsException(
        'Too many OTP requests. Try again in 10 minutes.',
        { errorCode: ErrorCode.OTP_RATE_LIMITED },
      );
    }

    const code = randomInt(100_000, 1_000_000).toString();
    await this.cache.set(codeKey(purpose, mobile), code, OTP.ttl);
    await this.cache.del(attemptsKey(purpose, mobile));
    await this.sms.send(mobile, `Your verification code is ${code}`);

    return code;
  }

  /**
   * Accepts and consumes a correct code; throws 401 otherwise. After
   * OTP.maxVerifyAttempts wrong guesses the code is burned (429), so a
   * 6-digit code cannot be brute-forced.
   */
  async verify(
    purpose: OtpPurpose,
    mobile: string,
    code: string,
  ): Promise<void> {
    const stored = await this.cache.get<string>(codeKey(purpose, mobile));
    if (!stored) throw invalidOtp();

    const attempts = await this.cache.increment(
      attemptsKey(purpose, mobile),
      OTP.ttl,
    );
    if (attempts > OTP.maxVerifyAttempts) {
      await this.cache.del(
        codeKey(purpose, mobile),
        attemptsKey(purpose, mobile),
      );
      throw new TooManyRequestsException(
        'Too many incorrect attempts. Request a new code.',
        { errorCode: ErrorCode.OTP_TOO_MANY_ATTEMPTS },
      );
    }

    if (!safeEqual(stored, code)) throw invalidOtp();

    // Only the request that actually deletes the code wins, so a code cannot
    // be used twice by concurrent requests.
    const consumed = await this.cache.del(codeKey(purpose, mobile));
    await this.cache.del(attemptsKey(purpose, mobile));
    if (!consumed) throw invalidOtp();
  }
}

const invalidOtp = () =>
  new UnauthorizedException('Invalid or expired OTP', {
    errorCode: ErrorCode.OTP_INVALID,
  });
