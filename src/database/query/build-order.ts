import { BadRequestException } from '@nestjs/common';
import { FindOptionsOrder, ObjectLiteral } from 'typeorm';

/** Parses `-createdAt,name` into `{ createdAt: 'DESC', name: 'ASC' }`. */
export function buildOrder<T extends ObjectLiteral>(
  ordering: string | undefined,
  allowedFields: readonly string[],
): FindOptionsOrder<T> {
  const order: Record<string, 'ASC' | 'DESC'> = {};
  if (!ordering) return order as FindOptionsOrder<T>;

  for (const part of ordering
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const descending = part.startsWith('-');
    const field = descending ? part.slice(1) : part;

    if (!allowedFields.includes(field)) {
      throw new BadRequestException(`Invalid ordering field: '${field}'`);
    }
    order[field] = descending ? 'DESC' : 'ASC';
  }

  return order as FindOptionsOrder<T>;
}
