import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { CleanupUploadsInterceptor } from './common/interceptors/cleanup-uploads.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { TimeoutInterceptor } from './common/interceptors/timeout.interceptor';
import { AccessLogMiddleware } from './common/middlewares/access-log.middleware';
import { RequestIdMiddleware } from './common/middlewares/request-id.middleware';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { envSchema } from './config/env.validation';
import { throttlerConfig } from './config/throttler.config';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './infrastructure/admin/admin.module';
import { CacheModule } from './infrastructure/cache/cache.module';
import { HealthModule } from './infrastructure/health/health.module';
import { LoggerModule } from './infrastructure/logger/logger.module';
import { SmsModule } from './infrastructure/sms/sms.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuthGuard } from './modules/auth/guards/auth.guard';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { FileModule } from './modules/file/file.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    LoggerModule,
    ThrottlerModule.forRoot(throttlerConfig),
    DatabaseModule,
    CacheModule,
    SmsModule,
    HealthModule,
    AdminModule,
    UsersModule,
    AuthModule,
    FileModule,
  ],
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Guards run in this order: rate limit → authenticate → authorize.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // Interceptors wrap the handler in this order (first = outermost).
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
    { provide: APP_INTERCEPTOR, useClass: CleanupUploadsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware, AccessLogMiddleware).forRoutes('*path');
  }
}
