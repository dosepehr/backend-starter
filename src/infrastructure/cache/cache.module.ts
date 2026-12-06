import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRedisConfig, REDIS_CONFIG } from './cache.config';
import { CacheService } from './cache.service';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CONFIG,
      inject: [ConfigService],
      useFactory: createRedisConfig,
    },
    CacheService,
  ],
  exports: [CacheService],
})
export class CacheModule {}
