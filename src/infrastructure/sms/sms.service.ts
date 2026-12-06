import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';

/**
 * Outgoing SMS. No provider is wired yet: outside production the text is
 * logged so OTP flows can be tested; in production nothing is sent and a
 * warning is logged (without the text, which would contain the code).
 *
 * To go live, call your provider (Kavenegar, Twilio, ...) in `send()`.
 */
@Injectable()
export class SmsService {
  private readonly isProduction: boolean;

  constructor(
    private readonly logger: AppLogger,
    config: ConfigService,
  ) {
    this.isProduction = config.get('NODE_ENV') === 'production';
  }

  send(mobile: string, text: string): Promise<void> {
    if (this.isProduction) {
      this.logger.warn(
        `SMS to ${mobile} not sent: no SMS provider configured`,
        SmsService.name,
      );
    } else {
      this.logger.debug(`SMS to ${mobile}: ${text}`, SmsService.name);
    }
    return Promise.resolve();
  }
}
