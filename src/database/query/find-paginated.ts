import { ObjectLiteral, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/responses/paginated-result';
import { buildFilter } from './build-filter';
import { buildOrder } from './build-order';
import { buildSearch } from './build-search';
import { ListConfig } from './list-config.interface';
import { ListQuery } from './list-query.decorator';

/** Filter + search + order + paginate a repository according to `config`. */
export async function findPaginated<T extends ObjectLiteral>(
  repository: Repository<T>,
  query: ListQuery,
  config: ListConfig<T>,
): Promise<PaginatedResult<T>> {
  const filter = buildFilter<T>(query.filters, config.filterableFields ?? []);
  const where = buildSearch<T>(
    query.search,
    config.searchableFields ?? [],
    filter.where,
  );
  const order = buildOrder<T>(
    query.ordering ?? config.defaultOrdering,
    config.orderableFields ?? [],
  );
  const { page, limit } = query;

  const [items, total] = await repository.findAndCount({
    where,
    order,
    relations: config.relations,
    withDeleted: query.withDeleted ?? filter.withDeleted,
    skip: (page - 1) * limit,
    take: limit,
  });

  const totalPages = Math.ceil(total / limit);
  return new PaginatedResult(items, {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  });
}
