import {
  createParamDecorator,
  ExecutionContext,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import { Request } from 'express';
import { createValidationPipe } from '@/common/pipes/validation.pipe';
import { ListQueryDto } from './list-query.dto';

/** Validated list parameters plus every other query param, kept as raw filters. */
export type ListQuery = ListQueryDto & { filters: Record<string, unknown> };

const LIST_PARAMS = new Set([
  'page',
  'limit',
  'ordering',
  'search',
  'withDeleted',
]);

@Injectable()
export class ListQueryPipe implements PipeTransform<Record<string, unknown>> {
  private readonly validation = createValidationPipe();

  async transform(raw: Record<string, unknown>): Promise<ListQuery> {
    const dto = (await this.validation.transform(raw, {
      type: 'query',
      metatype: ListQueryDto,
    })) as ListQueryDto;

    const filters = Object.fromEntries(
      Object.entries(raw).filter(([key]) => !LIST_PARAMS.has(key)),
    );
    return Object.assign(dto, { filters });
  }
}

const RawQuery = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<Request>().query,
);

/**
 * `@ListQuery() query: ListQuery` validates page/limit/ordering/search and
 * keeps every other param (`?role=ADMIN&createdAt[$gte]=2024-01-01`) as
 * `query.filters`. A plain `@Query() dto` would lose them to the global
 * ValidationPipe's whitelist.
 */
export const ListQuery = () => RawQuery(undefined, ListQueryPipe);
