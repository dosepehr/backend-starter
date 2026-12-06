import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiResponseOptions,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

export type DocsErrorCode = 400 | 401 | 403 | 404 | 409 | 429;

interface DocsErrorEntry {
  code: DocsErrorCode;
  description?: string;
}

const errorSchema = (
  description: string,
  message: string,
  withFieldErrors = false,
): ApiResponseOptions => ({
  description,
  schema: {
    properties: {
      status: { type: 'boolean', example: false },
      message: { type: 'string', example: message },
      ...(withFieldErrors && {
        errors: {
          type: 'object',
          additionalProperties: { type: 'array', items: { type: 'string' } },
          example: { field: ['field must not be empty'] },
        },
      }),
      requestId: { type: 'string', example: 'b3f1c2d4-…' },
    },
  },
});

const DEFAULTS: Record<
  DocsErrorCode,
  [decorator: (options: ApiResponseOptions) => MethodDecorator, message: string]
> = {
  400: [ApiBadRequestResponse, 'Validation failed'],
  401: [ApiUnauthorizedResponse, 'Unauthorized'],
  403: [ApiForbiddenResponse, 'Forbidden resource'],
  404: [ApiNotFoundResponse, 'Resource not found'],
  409: [ApiConflictResponse, 'Resource already exists'],
  429: [
    ApiTooManyRequestsResponse,
    'Too many requests. Please try again later.',
  ],
};

/** Documents error responses: `@DocsErrors(400, 404)` or `{ code, description }`. */
export function DocsErrors(...entries: (DocsErrorCode | DocsErrorEntry)[]) {
  return applyDecorators(
    ...entries.map((entry) => {
      const { code, description } =
        typeof entry === 'number'
          ? { code: entry, description: undefined }
          : entry;
      const [decorator, defaultMessage] = DEFAULTS[code];
      const message = description ?? defaultMessage;
      return decorator(errorSchema(message, message, code === 400));
    }),
  );
}
