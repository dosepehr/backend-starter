import { SetMetadata } from '@nestjs/common';

export const TIMEOUT_KEY = 'request_timeout';

/** Overrides the default 30s request timeout for a route or controller. */
export const RequestTimeout = (ms: number) => SetMetadata(TIMEOUT_KEY, ms);
