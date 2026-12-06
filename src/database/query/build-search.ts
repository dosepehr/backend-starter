import { FindOptionsWhere, ILike, ObjectLiteral } from 'typeorm';
import { escapeLike } from './like';

/**
 * Adds a case-insensitive "contains" search across `fields`, ORed together
 * and ANDed with the existing filter.
 */
export function buildSearch<T extends ObjectLiteral>(
  search: string | undefined,
  fields: readonly string[],
  filter: FindOptionsWhere<T> = {},
): FindOptionsWhere<T> | FindOptionsWhere<T>[] {
  const term = search?.trim();
  if (!term || fields.length === 0) return filter;

  const pattern = ILike(`%${escapeLike(term)}%`);
  return fields.map((field) => ({ ...filter, [field]: pattern }));
}
