import { FindOptionsRelations, ObjectLiteral } from 'typeorm';

type Field<T> = Extract<keyof T, string>;

export interface FilterableField<T> {
  field: Field<T>;
  type: 'string' | 'number' | 'boolean' | 'date';
  /** `?field=true` matches non-null rows, `?field=false` null rows. */
  nullable?: boolean;
}

/** What a list endpoint allows clients to filter, search and order by. */
export interface ListConfig<T extends ObjectLiteral> {
  filterableFields?: readonly FilterableField<T>[];
  searchableFields?: readonly Field<T>[];
  orderableFields?: readonly Field<T>[];
  /** Used when the client sends no `ordering`, e.g. `-createdAt`. */
  defaultOrdering?: string;
  relations?: FindOptionsRelations<T>;
}
