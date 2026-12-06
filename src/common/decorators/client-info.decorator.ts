import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

export interface ClientInfo {
  ip: string;
  userAgent: string;
}

const MAX_USER_AGENT_LENGTH = 255;

/** The caller's IP and user agent, e.g. for recording a session's device. */
export const ClientInfo = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ClientInfo => {
    const request = ctx.switchToHttp().getRequest<Request>();
    return {
      ip: request.ip ?? 'unknown',
      userAgent: (request.headers['user-agent'] ?? 'unknown').slice(
        0,
        MAX_USER_AGENT_LENGTH,
      ),
    };
  },
);
