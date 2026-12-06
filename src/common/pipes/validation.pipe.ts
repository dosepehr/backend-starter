import { ValidationPipe, ValidationPipeOptions } from '@nestjs/common';

export const VALIDATION_OPTIONS: ValidationPipeOptions = {
  whitelist: true,
  transform: true,
  // Errors arrive as `{ "field.nested": ["message"] }` (Nest 12+).
  errorFormat: 'grouped',
};

export const createValidationPipe = () =>
  new ValidationPipe(VALIDATION_OPTIONS);
