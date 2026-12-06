import { BadRequestException } from '@nestjs/common';
import {
  And,
  Between,
  FindOperator,
  FindOptionsWhere,
  ILike,
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Like,
  MoreThan,
  MoreThanOrEqual,
  Not,
  ObjectLiteral,
} from 'typeorm';
import { FilterableField } from './list-config.interface';
import { escapeLike } from './like';

type FieldType = FilterableField<unknown>['type'];

export interface FilterResult<T extends ObjectLiteral> {
  where: FindOptionsWhere<T>;
  /** True when the client filtered on `deletedAt=true` (soft-deleted rows). */
  withDeleted: boolean;
}

const invalid = (message: string) => new BadRequestException(message);

function parseValue(
  field: string,
  raw: unknown,
  type: FieldType,
  edge?: 'start' | 'end',
): unknown {
  if (typeof raw !== 'string') throw invalid(`Invalid value for '${field}'`);
  const value = raw.trim();

  switch (type) {
    case 'number': {
      const num = Number(value);
      if (value === '' || Number.isNaN(num)) {
        throw invalid(`'${field}' must be a number`);
      }
      return num;
    }
    case 'boolean':
      if (value === 'true') return true;
      if (value === 'false') return false;
      throw invalid(`'${field}' must be true or false`);
    case 'date': {
      // A bare date covers the whole day: 00:00 for a start, 23:59 for an end.
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
      const suffix = edge === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
      const date = new Date(isDateOnly ? `${value}${suffix}` : value);
      if (Number.isNaN(date.getTime())) {
        throw invalid(`'${field}' must be a date`);
      }
      return date;
    }
    default:
      return value;
  }
}

const text = (raw: unknown, field: string): string => {
  if (typeof raw !== 'string') throw invalid(`Invalid value for '${field}'`);
  return raw;
};

const splitList = (raw: unknown, field: string): string[] =>
  text(raw, field)
    .split(',')
    .map((part) => part.trim());

/** `?field[$op]=value` → TypeORM operator. */
function applyOperator(
  field: string,
  operator: string,
  raw: unknown,
  type: FieldType,
): unknown {
  const parse = (value: unknown, edge?: 'start' | 'end') =>
    parseValue(field, value, type, edge);

  switch (operator) {
    case '$eq':
      return parse(raw);
    case '$ne':
      return Not(parse(raw));
    case '$like':
      return Like(`%${escapeLike(text(raw, field))}%`);
    case '$ilike':
      return ILike(`%${escapeLike(text(raw, field))}%`);
    case '$gt':
      return MoreThan(parse(raw));
    case '$gte':
      return MoreThanOrEqual(parse(raw));
    case '$lt':
      return LessThan(parse(raw));
    case '$lte':
      return LessThanOrEqual(parse(raw));
    case '$in':
      return In(splitList(raw, field).map((value) => parse(value)));
    case '$between': {
      const parts = splitList(raw, field);
      if (parts.length !== 2) {
        throw invalid(`'${field}[$between]' needs exactly two values`);
      }
      return Between(parse(parts[0], 'start'), parse(parts[1], 'end'));
    }
    default:
      throw invalid(`Unknown filter operator '${operator}' on '${field}'`);
  }
}

/**
 * Builds a TypeORM `where` from query params, for whitelisted fields only.
 *
 * - `?role=ADMIN`                  equality
 * - `?age[$gte]=18&age[$lt]=65`    operators, combined with AND
 * - `?id=1&id=2`                   repeated param → IN
 * - `?email=true` / `=false`       not-null / null (fields marked `nullable`)
 */
export function buildFilter<T extends ObjectLiteral>(
  filters: Record<string, unknown>,
  fields: readonly FilterableField<T>[],
): FilterResult<T> {
  const where: Record<string, unknown> = {};
  let withDeleted = false;

  for (const { field, type, nullable } of fields) {
    const raw = filters[field];
    if (raw === undefined) continue;

    if (Array.isArray(raw)) {
      where[field] = In(raw.map((value) => parseValue(field, value, type)));
    } else if (typeof raw === 'object' && raw !== null) {
      const conditions = Object.entries(raw).map(([op, value]) =>
        applyOperator(field, op, value, type),
      ) as FindOperator<unknown>[];
      where[field] =
        conditions.length === 1 ? conditions[0] : And(...conditions);
    } else if (nullable && (raw === 'true' || raw === 'false')) {
      where[field] = raw === 'true' ? Not(IsNull()) : IsNull();
      if (field === 'deletedAt' && raw === 'true') withDeleted = true;
    } else {
      where[field] = parseValue(field, raw, type);
    }
  }

  return { where: where as FindOptionsWhere<T>, withDeleted };
}
