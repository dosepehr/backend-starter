import {
  createParamDecorator,
  ExecutionContext,
  InternalServerErrorException,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

/** The authenticated caller. Only valid on routes that are not `@Public()`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const { user } = ctx.switchToHttp().getRequest<Request>();
    if (!user) {
      // Programming error: @CurrentUser() used on a @Public() route.
      throw new InternalServerErrorException(
        'No authenticated user on request',
      );
    }
    return user;
  },
);
