import { SkipThrottle } from '@nestjs/throttler';
import { throttlerConfig } from '@/config/throttler.config';

const ALL_THROTTLERS = Object.fromEntries(
  (Array.isArray(throttlerConfig)
    ? throttlerConfig
    : throttlerConfig.throttlers
  ).map(({ name }) => [name ?? 'default', true]),
);

/**
 * Exempts a route or controller from every configured throttler.
 * Plain `@SkipThrottle()` only skips a throttler named "default", and ours
 * are named, so it would silently do nothing.
 */
export const SkipThrottling = () => SkipThrottle(ALL_THROTTLERS);
