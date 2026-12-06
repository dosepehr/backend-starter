import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FindOptionsWhere, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/responses/paginated-result';
import { currentAuditUser } from './audit/audit.context';
import { AuditableEntity } from './auditable.entity';
import { findPaginated } from './query/find-paginated';
import { ListConfig } from './query/list-config.interface';
import { ListQuery } from './query/list-query.decorator';

type Target<T> = number | FindOptionsWhere<T>;

/** List, soft delete, recover and hard delete for any AuditableEntity. */
export abstract class BaseService<T extends AuditableEntity> {
  constructor(protected readonly repository: Repository<T>) {}

  findAll(
    query: ListQuery,
    config: ListConfig<T>,
  ): Promise<PaginatedResult<T>> {
    return findPaginated(this.repository, query, config);
  }

  /** Soft-deletes and records who did it. Returns the deleted entity. */
  async softRemove(target: Target<T>): Promise<T> {
    const entity = await this.findOrFail(target);

    entity.deletedBy = currentAuditUser();
    await this.repository.manager.transaction(async (manager) => {
      // softRemove() only writes deletedAt, so persist deletedBy first.
      await manager.save(entity);
      await manager.softRemove(entity);
    });

    return entity;
  }

  /** Restores a soft-deleted entity and records who did it. */
  async recover(target: Target<T>): Promise<T> {
    const entity = await this.findOrFail(target, true);
    if (!entity.deletedAt) {
      throw new BadRequestException('Entity is not deleted');
    }

    await this.repository.manager.transaction(async (manager) => {
      await manager.recover(entity);
      entity.deletedBy = null;
      entity.recoveredBy = currentAuditUser();
      entity.recoveredAt = new Date();
      await manager.save(entity);
    });

    return entity;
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
