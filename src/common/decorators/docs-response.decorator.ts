import { applyDecorators, Type } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { ResponseMessage } from './response-message.decorator';

interface DocsResponseOptions {
  status?: 200 | 201;
  isArray?: boolean;
}

/**
 * Single source of truth for a success response: sets the runtime `message`
 * and documents the envelope (with `data` typed as `model`) in Swagger.
 */
export function DocsResponse<T>(
  message: string,
  model?: Type<T>,
  { status = 200, isArray = false }: DocsResponseOptions = {},
) {
  const modelRef = model && { $ref: getSchemaPath(model) };
  const dataSchema = modelRef
    ? isArray
      ? { type: 'array', items: modelRef }
      : modelRef
    : { type: 'object', nullable: true };

  const ResponseDecorator = status === 201 ? ApiCreatedResponse : ApiOkResponse;

  return applyDecorators(
    ResponseMessage(message),
    ...(model ? [ApiExtraModels(model)] : []),
    ResponseDecorator({
      description: message,
      schema: {
        properties: {
          status: { type: 'boolean', example: true },
          message: { type: 'string', example: message },
          data: dataSchema,
        },
      },
    }),
  );
}
