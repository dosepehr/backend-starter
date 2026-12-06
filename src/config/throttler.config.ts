import { ThrottlerModuleOptions } from '@nestjs/throttler';

// In-memory storage: limits are per process. Running several instances needs
// a shared store (e.g. a Redis ThrottlerStorage).
export const throttlerConfig: ThrottlerModuleOptions = {
  throttlers: [
    { name: 'short', ttl: 1_000, limit: 10 },
    { name: 'long', ttl: 60_000, limit: 100 },
  ],
  errorMessage: 'Too many requests. Please try again later.',
};
