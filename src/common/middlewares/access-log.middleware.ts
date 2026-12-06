import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';

/**
 * One log line per finished request, including requests rejected by guards
 * or pipes. Error responses add the message set by AllExceptionsFilter.
 */
@Injectable()
export class AccessLogMiddleware implements NestMiddleware {
  constructor(private readonly logger: AppLogger) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const startedAt = Date.now();

    res.on('finish', () => {
      const { statusCode } = res;
      const errorMessage = res.locals.errorMessage as string | undefined;
      const line =
        `${req.method} ${req.originalUrl} → ${statusCode} (${Date.now() - startedAt}ms)` +
        ` | reqId: ${req.requestId ?? '-'}` +
        (errorMessage ? ` | ${errorMessage}` : '');

      if (statusCode >= 500) this.logger.error(line, undefined, 'HTTP');
      else if (statusCode >= 400) this.logger.warn(line, 'HTTP');
      else this.logger.log(line, 'HTTP');
    });

    next();
  }
}
