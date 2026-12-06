import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseConfig } from '@/config/database.config';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditSubscriber } from './audit/audit.subscriber';

@Module({
  imports: [TypeOrmModule.forRootAsync(databaseConfig)],
  providers: [
    AuditSubscriber,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class DatabaseModule {}
