import {
  HttpException,
  HttpExceptionOptions,
  HttpStatus,
} from '@nestjs/common';

export class TooManyRequestsException extends HttpException {
  constructor(message = 'Too many requests', options?: HttpExceptionOptions) {
    super(message, HttpStatus.TOO_MANY_REQUESTS, options);
  }
}
