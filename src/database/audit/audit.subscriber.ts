import { Injectable } from '@nestjs/common';
import {
  DataSource,
  EntitySubscriberInterface,
  InsertEvent,
  UpdateEvent,
} from 'typeorm';
import { AuditableEntity } from '../auditable.entity';
import { currentAuditUser } from './audit.context';

/**
 * Stamps `createdBy`/`updatedBy` on AuditableEntity saves made during a
 * request. Soft delete and recover are stamped by BaseService instead:
 * TypeORM's softRemove()/recover() only write the deletedAt column, so
 * anything set in those hooks would never be persisted.
 */
@Injectable()
export class AuditSubscriber implements EntitySubscriberInterface {
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  beforeInsert(event: InsertEvent<unknown>) {
    const actor = currentAuditUser();
    if (!actor || !(event.entity instanceof AuditableEntity)) return;

    event.entity.createdBy = actor;
    event.entity.updatedBy = actor;
  }

  beforeUpdate(event: UpdateEvent<unknown>) {
    const actor = currentAuditUser();
    if (!actor || !(event.entity instanceof AuditableEntity)) return;

    event.entity.updatedBy = actor;
  }
}
