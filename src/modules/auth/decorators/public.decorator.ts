import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Skips AuthGuard: the route needs no access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
