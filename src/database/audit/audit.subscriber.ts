import { Injectable } from '@nestjs/common';
import {
  DataSource,
  EntityMetadata,
  EntitySubscriberInterface,
  InsertEvent,
  ObjectLiteral,
  RecoverEvent,
  SoftRemoveEvent,
  UpdateEvent,
} from 'typeorm';
import { AuditableEntity } from '../auditable.entity';
import { currentAuditUser } from './audit.context';

type AuditValues = ObjectLiteral &
  Partial<
    Pick<
      AuditableEntity,
      'createdBy' | 'updatedBy' | 'deletedBy' | 'recoveredBy' | 'recoveredAt'
    >
  >;

const isAuditable = (metadata: EntityMetadata): boolean =>
  typeof metadata.target === 'function' &&
  metadata.target.prototype instanceof AuditableEntity;

/**
 * Fills the audit columns of every AuditableEntity — including entities
 * added later — whichever TypeORM API writes them, as long as the write
 * happens during a request (see AuditInterceptor):
 *
 * - `save()` / `insert()`  → createdBy, updatedBy
 * - `save()` / `update()`  → updatedBy
 * - `softRemove(entity)`   → deletedBy
 * - `recover(entity)`      → recoveredBy, recoveredAt; deletedBy cleared
 *
 * `softDelete()` / `restore()` are rejected for auditable entities: TypeORM
 * does not tell subscribers which rows they touch, so they cannot be audited.
 */
@Injectable()
export class AuditSubscriber implements EntitySubscriberInterface {
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  // `event.entity` is the entity for save(), or the plain values object for
  // insert()/update(); both are written to the row after this hook.

  beforeInsert(event: InsertEvent<AuditValues>) {
    const actor = currentAuditUser();
    if (!actor || !event.entity || !isAuditable(event.metadata)) return;

    event.entity.createdBy ??= actor;
    event.entity.updatedBy = actor;
  }

  beforeUpdate(event: UpdateEvent<AuditValues>) {
    const actor = currentAuditUser();
    if (!actor || !event.entity || !isAuditable(event.metadata)) return;

    event.entity.updatedBy = actor;
  }

  beforeSoftRemove(event: SoftRemoveEvent<AuditValues>) {
    rejectBulkWrite(event, 'softRemove(entity)', 'softDelete()');
  }

  beforeRecover(event: RecoverEvent<AuditValues>) {
    rejectBulkWrite(event, 'recover(entity)', 'restore()');
  }

  // softRemove()/recover() only write deletedAt, so the "who" columns are set
  // with a follow-up UPDATE on the same transaction.

  async afterSoftRemove(event: SoftRemoveEvent<AuditValues>) {
    const actor = currentAuditUser();
    if (!actor || !event.entityId || !isAuditable(event.metadata)) return;

    await this.stamp(event, { deletedBy: actor });
  }

  async afterRecover(event: RecoverEvent<AuditValues>) {
    if (!event.entityId || !isAuditable(event.metadata)) return;

    await this.stamp(event, {
      deletedBy: null,
      recoveredBy: currentAuditUser(),
      recoveredAt: new Date(),
    });
  }

  private async stamp(
    event: SoftRemoveEvent<AuditValues> | RecoverEvent<AuditValues>,
    values: AuditValues,
  ): Promise<void> {
    await event.manager.update(
      event.metadata.target,
      event.entityId as ObjectLiteral,
      values,
    );
    // Keep the in-memory entity (often returned to the client) in sync.
    if (event.entity) Object.assign(event.entity, values);
  }
}

function rejectBulkWrite(
  event: SoftRemoveEvent<AuditValues> | RecoverEvent<AuditValues>,
  use: string,
  instead: string,
): void {
  // Without an entity the event comes from the query-builder API.
  if (!event.entity && isAuditable(event.metadata)) {
    throw new Error(
      `${event.metadata.name}: use ${use} instead of ${instead} so the audit trail is recorded`,
    );
  }
}
