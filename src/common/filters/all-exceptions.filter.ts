import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { Request, Response } from 'express';
import { ErrorResponse } from '../interfaces/api-response.interface';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';

interface ResolvedError {
  status: number;
  message: string;
  /** Explicit `errorCode` of the exception; defaults to the status name. */
  code?: string;
  errors?: Record<string, string[]>;
}

const INTERNAL_ERROR: ResolvedError = {
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  message: 'Internal server error',
};

// Common MySQL driver error codes mapped to a clean HTTP status + message,
// so a raw QueryFailedError never leaks driver internals.
const MYSQL_ERRORS: Record<string, ResolvedError> = {
  ER_DUP_ENTRY: {
    status: HttpStatus.CONFLICT,
    message: 'Resource already exists',
  },
  ER_ROW_IS_REFERENCED_2: {
    status: HttpStatus.CONFLICT,
    message: 'Resource is referenced by other records',
  },
  ER_NO_REFERENCED_ROW_2: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Referenced resource does not exist',
  },
  ER_DATA_TOO_LONG: {
    status: HttpStatus.BAD_REQUEST,
    message: 'One or more fields exceed the allowed length',
  },
};

/**
 * Turns every thrown value into the standard error envelope. Unknown errors
 * become a generic 500: their message and stack go to the log, never to the
 * client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const { requestId } = request;

    if (isHealthCheckError(exception)) {
      // Terminus' own body; drop `details`, which repeats `info` + `error`.
      const { details: _details, ...body } = exception.getResponse() as Record<
        string,
        unknown
      >;
      response
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .json({ ...body, requestId });
      return;
    }

    const resolved = resolveError(exception);

    // The access log prints this next to the request line.
    response.locals.errorMessage = resolved.message;
    if (resolved.status >= 500) {
      this.logger.error(
        `${request.method} ${request.originalUrl} | reqId: ${requestId} | ${describe(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
        AllExceptionsFilter.name,
      );
    }

    const body: ErrorResponse = {
      status: false,
      code: resolved.code ?? HttpStatus[resolved.status] ?? 'ERROR',
      message: resolved.message,
      ...(resolved.errors && { errors: resolved.errors }),
      requestId,
    };

    response.status(resolved.status).json(body);
  }
}

function resolveError(exception: unknown): ResolvedError {
  if (exception instanceof HttpException) {
    return resolveHttpException(exception);
  }
  if (exception instanceof QueryFailedError) {
    const code = (exception.driverError as { code?: string } | undefined)?.code;
    return (code && MYSQL_ERRORS[code]) || INTERNAL_ERROR;
  }
  return INTERNAL_ERROR;
}

function resolveHttpException(exception: HttpException): ResolvedError {
  const status = exception.getStatus();
  const { errorCode } = exception;
  const body = exception.getResponse();
  const { message, errors } = (
    typeof body === 'string' ? { message: body } : body
  ) as { message?: unknown; errors?: Record<string, string[]> };

  // Field errors passed explicitly: { message, errors }.
  if (errors && typeof errors === 'object') {
    return {
      status,
      code: errorCode,
      message: typeof message === 'string' ? message : 'Validation failed',
      errors,
    };
  }
  // ValidationPipe with errorFormat 'grouped': message is { field: [messages] }.
  if (message && typeof message === 'object' && !Array.isArray(message)) {
    return {
      status,
      code: errorCode,
      message: 'Validation failed',
      errors: message as Record<string, string[]>,
    };
  }
  if (Array.isArray(message)) {
    return { status, code: errorCode, message: message.join('; ') };
  }
  return {
    status,
    code: errorCode,
    message: typeof message === 'string' ? message : exception.message,
  };
}

function isHealthCheckError(
  exception: unknown,
): exception is ServiceUnavailableException {
  if (!(exception instanceof ServiceUnavailableException)) return false;
  const body = exception.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    'info' in body &&
    'error' in body
  );
}

function describe(exception: unknown): string {
  if (exception instanceof Error) return exception.message;
  return String(exception);
}
