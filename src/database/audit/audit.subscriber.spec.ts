import { DataSource, EntityMetadata } from 'typeorm';
import { User } from '@/modules/users/entities/user.entity';
import { AuditableEntity } from '../auditable.entity';
import { auditContext } from './audit.context';
import { AuditSubscriber } from './audit.subscriber';

class Thing extends AuditableEntity {}
class Plain {}

const metadataOf = (target: unknown) =>
  ({ target, name: (target as { name: string }).name }) as EntityMetadata;

const asActor = <T>(userId: number | null, fn: () => T): T =>
  auditContext.run({ userId }, fn);

const actor = (id: number) => ({ id }) as User;

describe('AuditSubscriber', () => {
  const subscriber = new AuditSubscriber({
    subscribers: [],
  } as unknown as DataSource);
  const thing = metadataOf(Thing);

  describe('inserts and updates', () => {
    it('stamps createdBy and updatedBy on insert, for entities and plain values', () => {
      const values: Record<string, unknown> = { url: 'x' };
      asActor(7, () =>
        subscriber.beforeInsert({ entity: values, metadata: thing } as never),
      );
      expect(values).toMatchObject({
        createdBy: actor(7),
        updatedBy: actor(7),
      });
    });

    it('keeps an explicit createdBy', () => {
      const values: Record<string, unknown> = { createdBy: actor(1) };
      asActor(7, () =>
        subscriber.beforeInsert({ entity: values, metadata: thing } as never),
      );
      expect(values.createdBy).toEqual(actor(1));
    });

    it('stamps updatedBy on update, including update() value sets', () => {
      const valuesSet: Record<string, unknown> = { password: 'hash' };
      asActor(7, () =>
        subscriber.beforeUpdate({
          entity: valuesSet,
          metadata: thing,
        } as never),
      );
      expect(valuesSet.updatedBy).toEqual(actor(7));
    });

    it('does nothing outside a request or for non-auditable entities', () => {
      const anonymous: Record<string, unknown> = {};
      asActor(null, () =>
        subscriber.beforeInsert({
          entity: anonymous,
          metadata: thing,
        } as never),
      );
      const plain: Record<string, unknown> = {};
      asActor(7, () =>
        subscriber.beforeInsert({
          entity: plain,
          metadata: metadataOf(Plain),
        } as never),
      );
      expect(anonymous).toEqual({});
      expect(plain).toEqual({});
    });
  });

  describe('soft delete and recover', () => {
    const manager = { update: jest.fn().mockResolvedValue(undefined) };
    beforeEach(() => manager.update.mockClear());

    it('records deletedBy after softRemove, on the same transaction', async () => {
      const entity = new Thing();
      await asActor(7, () =>
        subscriber.afterSoftRemove({
          entity,
          entityId: { id: 3 },
          metadata: thing,
          manager,
        } as never),
      );
      expect(manager.update).toHaveBeenCalledWith(
        Thing,
        { id: 3 },
        {
          deletedBy: actor(7),
        },
      );
      expect(entity.deletedBy).toEqual(actor(7));
    });

    it('records recoveredBy/recoveredAt and clears deletedBy after recover', async () => {
      const entity = new Thing();
      entity.deletedBy = actor(1);
      await asActor(7, () =>
        subscriber.afterRecover({
          entity,
          entityId: { id: 3 },
          metadata: thing,
          manager,
        } as never),
      );
      const [, , values] = manager.update.mock.calls[0] as [
        unknown,
        unknown,
        Record<string, unknown>,
      ];
      expect(values).toMatchObject({ deletedBy: null, recoveredBy: actor(7) });
      expect(values.recoveredAt).toBeInstanceOf(Date);
      expect(entity.deletedBy).toBeNull();
    });

    it('rejects softDelete()/restore() on auditable entities', () => {
      expect(() =>
        subscriber.beforeSoftRemove({ metadata: thing } as never),
      ).toThrow('use softRemove(entity) instead of softDelete()');
      expect(() =>
        subscriber.beforeRecover({ metadata: thing } as never),
      ).toThrow('use recover(entity) instead of restore()');
    });

    it('allows softRemove(entity)/recover(entity)', () => {
      const event = { entity: new Thing(), metadata: thing } as never;
      expect(() => subscriber.beforeSoftRemove(event)).not.toThrow();
      expect(() => subscriber.beforeRecover(event)).not.toThrow();
    });
  });
});
