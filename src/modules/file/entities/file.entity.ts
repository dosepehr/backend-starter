import { ApiProperty } from '@nestjs/swagger';
import { Expose } from 'class-transformer';
import { Column, Entity } from 'typeorm';
import { AuditableEntity } from '@/database/auditable.entity';

@Entity('files')
export class File extends AuditableEntity {
  @ApiProperty({ example: '/uploads/avatars/3f2b….webp' })
  @Expose()
  @Column()
  url: string;
}
