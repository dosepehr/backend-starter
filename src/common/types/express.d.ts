import { AuthenticatedUser } from '@/modules/auth/interfaces/authenticated-user.interface';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by RequestIdMiddleware on every request. */
    requestId: string;
    /** Set by AuthGuard on protected routes. */
    user?: AuthenticatedUser;
  }
}
