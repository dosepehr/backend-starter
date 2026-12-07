import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FindOptionsWhere, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/responses/paginated-result';
import { AuditableEntity } from './auditable.entity';
import { findPaginated } from './query/find-paginated';
import { ListConfig } from './query/list-config.interface';
import { ListQuery } from './query/list-query.decorator';

type Target<T> = number | FindOptionsWhere<T>;

/**
 * List, soft delete, recover and hard delete for any AuditableEntity.
 * Audit columns are filled by AuditSubscriber.
 */
export abstract class BaseService<T extends AuditableEntity> {
  constructor(protected readonly repository: Repository<T>) {}

  findAll(
    query: ListQuery,
    config: ListConfig<T>,
  ): Promise<PaginatedResult<T>> {
    return findPaginated(this.repository, query, config);
  }

  /** Soft-deletes (sets deletedAt/deletedBy). Returns the deleted entity. */
  async softRemove(target: Target<T>): Promise<T> {
    return this.repository.softRemove(await this.findOrFail(target));
  }

  /** Restores a soft-deleted entity (sets recoveredAt/recoveredBy). */
  async recover(target: Target<T>): Promise<T> {
    const entity = await this.findOrFail(target, true);
    if (!entity.deletedAt) {
      throw new BadRequestException('Entity is not deleted');
    }
    return this.repository.recover(entity);
  }

  /** Permanently deletes, including already soft-deleted rows. */
  async hardRemove(target: Target<T>): Promise<void> {
    await this.repository.remove(await this.findOrFail(target, true));
  }

  protected async findOrFail(
    target: Target<T>,
    withDeleted = false,
  ): Promise<T> {
    const where =
      typeof target === 'number'
        ? ({ id: target } as FindOptionsWhere<T>)
        : target;

    const entity = await this.repository.findOne({ where, withDeleted });
    if (!entity) throw new NotFoundException('Entity not found');
    return entity;
  }
}
