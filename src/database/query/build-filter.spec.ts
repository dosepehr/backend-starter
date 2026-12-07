import { BadRequestException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { buildFilter } from './build-filter';
import { buildOrder } from './build-order';
import { buildSearch } from './build-search';
import { FilterableField } from './list-config.interface';

interface Row {
  id: number;
  name: string;
  active: boolean;
  createdAt: Date;
  deletedAt: Date | null;
}

const fields: FilterableField<Row>[] = [
  { field: 'id', type: 'number' },
  { field: 'name', type: 'string' },
  { field: 'active', type: 'boolean' },
  { field: 'createdAt', type: 'date' },
  { field: 'deletedAt', type: 'date', nullable: true },
];

const operator = (value: unknown) => value as FindOperator<unknown>;

describe('buildFilter', () => {
  it('ignores params that are not filterable', () => {
    expect(buildFilter<Row>({ password: 'x' }, fields).where).toEqual({});
  });

  it('parses plain values by field type', () => {
    const { where } = buildFilter<Row>({ id: '7', active: 'true' }, fields);
    expect(where).toEqual({ id: 7, active: true });
  });

  it('turns repeated params into IN', () => {
    const { where } = buildFilter<Row>({ id: ['1', '2'] }, fields);
    expect(operator(where.id).type).toBe('in');
    expect(operator(where.id).value).toEqual([1, 2]);
  });

  it('applies operators and combines several with AND', () => {
    const { where } = buildFilter<Row>(
      { createdAt: { $gte: '2024-01-01', $lt: '2024-02-01' } },
      fields,
    );
    expect(operator(where.createdAt).type).toBe('and');
  });

  it('expands a bare end date in $between to the end of that day', () => {
    const { where } = buildFilter<Row>(
      { createdAt: { $between: '2024-01-01,2024-01-31' } },
      fields,
    );
    const [from, to] = operator(where.createdAt).value as Date[];
    expect(from.toISOString()).toBe('2024-01-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2024-01-31T23:59:59.999Z');
  });

  it('escapes LIKE wildcards in user input', () => {
    const { where } = buildFilter<Row>({ name: { $like: '50%_off' } }, fields);
    expect(operator(where.name).value).toBe('%50\\%\\_off%');
  });

  it('handles nullable fields and enables withDeleted for deletedAt=true', () => {
    const result = buildFilter<Row>({ deletedAt: 'true' }, fields);
    expect(operator(result.where.deletedAt).type).toBe('not');
    expect(result.withDeleted).toBe(true);
  });

  it.each([
    [{ id: 'abc' }, "'id' must be a number"],
    [{ active: 'yes' }, "'active' must be true or false"],
    [{ createdAt: 'not-a-date' }, "'createdAt' must be a date"],
    [{ id: { $regex: '.*' } }, "Unknown filter operator '$regex'"],
    [{ id: { $between: '1' } }, 'needs exactly two values'],
    [{ name: { $like: { nested: '1' } } }, "Invalid value for 'name'"],
  ])('rejects %j with 400', (filters, message) => {
    expect(() => buildFilter<Row>(filters, fields)).toThrow(
      BadRequestException,
    );
    expect(() => buildFilter<Row>(filters, fields)).toThrow(message);
  });
});

describe('buildFilter operators', () => {
  it.each([
    ['$eq', { id: { $eq: '3' } }, 'equal', 3],
    ['$ne', { id: { $ne: '3' } }, 'not', 3],
    ['$gt', { id: { $gt: '3' } }, 'moreThan', 3],
    ['$gte', { id: { $gte: '3' } }, 'moreThanOrEqual', 3],
    ['$lt', { id: { $lt: '3' } }, 'lessThan', 3],
    ['$lte', { id: { $lte: '3' } }, 'lessThanOrEqual', 3],
    ['$in', { id: { $in: '1, 2' } }, 'in', [1, 2]],
    ['$ilike', { name: { $ilike: 'Jo' } }, 'ilike', '%Jo%'],
  ])('%s', (_op, filters, type, value) => {
    const where = buildFilter<Row>(filters, fields).where as Record<
      string,
      unknown
    >;
    const condition = Object.values(where)[0];
    if (type === 'equal') {
      expect(condition).toBe(value);
    } else {
      expect(operator(condition).type).toBe(type);
      expect(operator(condition).value).toEqual(value);
    }
  });

  it('nullable=false matches NULL; non-string plain values are rejected', () => {
    expect(
      operator(buildFilter<Row>({ deletedAt: 'false' }, fields).where.deletedAt)
        .type,
    ).toBe('isNull');
    expect(() => buildFilter<Row>({ name: 5 }, fields)).toThrow(
      "Invalid value for 'name'",
    );
    expect(() => buildFilter<Row>({ id: { $in: 5 } }, fields)).toThrow(
      "Invalid value for 'id'",
    );
  });

  it('booleans accept false; full ISO dates are kept as given', () => {
    expect(buildFilter<Row>({ active: 'false' }, fields).where.active).toBe(
      false,
    );
    const where = buildFilter<Row>(
      { createdAt: '2024-01-02T03:04:05Z' },
      fields,
    ).where;
    expect((where.createdAt as Date).toISOString()).toBe(
      '2024-01-02T03:04:05.000Z',
    );
  });
});

describe('buildOrder', () => {
  it('parses direction prefixes', () => {
    expect(buildOrder('-createdAt,name', ['createdAt', 'name'])).toEqual({
      createdAt: 'DESC',
      name: 'ASC',
    });
  });

  it('rejects fields that are not orderable', () => {
    expect(() => buildOrder('password', ['name'])).toThrow(BadRequestException);
  });
});

describe('buildSearch', () => {
  it('returns the filter unchanged without a search term', () => {
    expect(buildSearch<Row>('  ', ['name'], { id: 1 })).toEqual({ id: 1 });
  });

  it('ORs the term across fields, keeping the filter in each branch', () => {
    const where = buildSearch<Row>('jo', ['name'], { id: 1 }) as object[];
    expect(where).toHaveLength(1);
    expect(where[0]).toMatchObject({ id: 1 });
    expect(operator((where[0] as Record<string, unknown>).name).type).toBe(
      'ilike',
    );
  });
});
