import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Exclude, Expose } from 'class-transformer';
import { Column, Entity } from 'typeorm';
import { AuditableEntity } from '@/database/auditable.entity';
import { UserRole } from '../enums/user-role.enum';

@Entity('users')
export class User extends AuditableEntity {
  @ApiProperty({ example: 'john_doe' })
  @Expose()
  @Column({ length: 20, unique: true })
  name: string;

  @ApiProperty({ example: '09123456789' })
  @Expose()
  @Column({ length: 11, unique: true })
  mobile: string;

  @ApiPropertyOptional({ example: 'john@example.com', nullable: true })
  @Expose()
  @Column({ type: 'varchar', length: 100, unique: true, nullable: true })
  email: string | null;

  /** bcrypt hash. Never selected unless asked for, never serialised. */
  @Exclude()
  @Column({ select: false })
  password: string;

  @ApiProperty({ enum: UserRole, example: UserRole.USER })
  @Expose()
  @Column({ type: 'enum', enum: UserRole, default: UserRole.USER })
  role: UserRole;
}
