import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { instanceToPlain } from 'class-transformer';
import { Observable, map } from 'rxjs';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator';
import { SuccessResponse } from '../interfaces/api-response.interface';
import { PaginatedResult } from '../responses/paginated-result';

/**
 * Only properties marked `@Expose()` are sent. That makes every response
 * safe by default: a new entity column stays private until it is exposed.
 */
function serialize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object') {
    return instanceToPlain(value, { excludeExtraneousValues: true });
  }
  return value;
}

/** Wraps every successful response in `{ status, message?, data?, meta? }`. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const message = this.reflector.get<string | undefined>(
      RESPONSE_MESSAGE_KEY,
      context.getHandler(),
    );

    return next.handle().pipe(
      map((body: unknown) => {
        if (body instanceof StreamableFile) return body;

        const envelope: SuccessResponse = {
          status: true,
          ...(message && { message }),
        };

        if (body instanceof PaginatedResult) {
          return { ...envelope, data: serialize(body.items), meta: body.meta };
        }
        if (body !== undefined && body !== null) {
          envelope.data = serialize(body);
        }
        return envelope;
      }),
    );
  }
}
