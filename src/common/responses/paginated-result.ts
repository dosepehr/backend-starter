import { PaginationMeta } from '../interfaces/api-response.interface';

/**
 * Returned by list endpoints. ResponseInterceptor recognises it by class (not
 * by shape) and turns it into `{ status, data: items, meta }`.
 */
export class PaginatedResult<T> {
  constructor(
    readonly items: T[],
    readonly meta: PaginationMeta,
  ) {}
}
