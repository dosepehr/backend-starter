import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, throwError, TimeoutError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';
import { TIMEOUT_KEY } from '../decorators/request-timeout.decorator';

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Fails a request with 408 after the allowed time (30s, or `@RequestTimeout()`).
 * The handler's own work is not cancelled.
 */
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ms =
      this.reflector.getAllAndOverride<number | undefined>(TIMEOUT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_REQUEST_TIMEOUT_MS;

    return next.handle().pipe(
      timeout(ms),
      catchError((err: unknown) =>
        throwError(() =>
          err instanceof TimeoutError
            ? new RequestTimeoutException(
                `Request exceeded the maximum allowed time of ${ms}ms`,
              )
            : err,
        ),
      ),
    );
  }
}
