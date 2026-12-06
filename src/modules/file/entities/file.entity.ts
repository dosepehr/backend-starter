import { ApiProperty } from '@nestjs/swagger';
import { Expose } from 'class-transformer';
import {
  BaseEntity,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('files')
export class File extends BaseEntity {
  @ApiProperty({ example: 1 })
  @Expose()
  @PrimaryGeneratedColumn()
  id: number;

  @ApiProperty({ example: '/uploads/avatars/3f2b….webp' })
  @Expose()
  @Column()
  url: string;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  @Expose()
  @CreateDateColumn()
  createdAt: Date;
}
