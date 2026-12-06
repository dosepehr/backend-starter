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
 * Base class for entities: id, timestamps, soft delete and an audit trail.
 * `createdBy`/`updatedBy` are filled by AuditSubscriber; `deletedBy`,
 * `recoveredBy` and `recoveredAt` by BaseService.
 */
export abstract class AuditableEntity extends BaseEntity {
  @ApiProperty({ example: 1 })
  @Expose()
  @PrimaryGeneratedColumn()
  id: number;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  @Expose()
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  @Expose()
  @UpdateDateColumn()
  updatedAt: Date;

  @ApiPropertyOptional({ example: null, nullable: true })
  @Expose()
  @DeleteDateColumn()
  deletedAt: Date | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  @Expose()
  @Column({ type: 'timestamp', nullable: true, default: null })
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
