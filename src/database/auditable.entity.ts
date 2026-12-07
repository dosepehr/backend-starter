import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Transform, Type } from 'class-transformer';
import {
  BaseEntity,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  FindOptionsRelations,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
// Type-only: User extends this class, so a runtime import would be circular
// (whichever file loads first sees the other as undefined). The relations
// below name the target entity as a string instead.
import type { User } from '@/modules/users/entities/user.entity';

class AuditUserDto {
  @ApiProperty({ example: 1 })
  @Expose()
  id: number;

  @ApiProperty({ example: 'john_doe' })
  @Expose()
  name: string;
}

/**
 * Whole-second timestamps on purpose. TypeORM's query builders (used by
 * update(), softRemove() and save() of an existing row) write a bare
 * CURRENT_TIMESTAMP, while inserts would use CURRENT_TIMESTAMP(6). Mixing the
 * two can store an updatedAt earlier than createdAt within the same second.
 */
const SECOND_PRECISION = {
  precision: 0,
  default: () => 'CURRENT_TIMESTAMP',
} as const;

/** A nullable "who did it" relation to User, serialised as `{ id, name }`. */
const AuditUser = (column: string) =>
  applyDecorators(
    ApiPropertyOptional({ type: AuditUserDto, nullable: true }),
    Expose(),
    Transform(({ value }: { value?: User | null }) =>
      value ? { id: value.id, name: value.name } : null,
    ),
    Type(() => AuditUserDto),
    ManyToOne('User', { nullable: true, onDelete: 'SET NULL' }),
    JoinColumn({ name: column }),
  );

/**
 * Base class for every entity: id, timestamps, soft delete and an audit
 * trail. AuditSubscriber fills createdBy/updatedBy/deletedBy/recoveredBy
 * and recoveredAt automatically; entities only need to extend this class.
 * A unit test fails if an entity does not.
 */
export abstract class AuditableEntity extends BaseEntity {
  @ApiProperty({ example: 1 })
  @Expose()
  @PrimaryGeneratedColumn()
  id: number;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  @Expose()
  @CreateDateColumn(SECOND_PRECISION)
  createdAt: Date;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  @Expose()
  @UpdateDateColumn({ ...SECOND_PRECISION, onUpdate: 'CURRENT_TIMESTAMP' })
  updatedAt: Date;

  @ApiPropertyOptional({ example: null, nullable: true })
  @Expose()
  @DeleteDateColumn({ precision: 0 })
  deletedAt: Date | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  @Expose()
  @Column({ type: 'datetime', precision: 0, nullable: true, default: null })
  recoveredAt: Date | null;

  @AuditUser('createdBy')
  createdBy?: User | null;

  @AuditUser('updatedBy')
  updatedBy?: User | null;

  @AuditUser('deletedBy')
  deletedBy?: User | null;

  @AuditUser('recoveredBy')
  recoveredBy?: User | null;
}

/** Pass as `relations` to load the four audit users (one join each). */
export const AUDIT_RELATIONS = {
  createdBy: true,
  updatedBy: true,
  deletedBy: true,
  recoveredBy: true,
} satisfies FindOptionsRelations<AuditableEntity>;
