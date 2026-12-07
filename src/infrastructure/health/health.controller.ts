import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  DiskHealthIndicator,
  HealthCheck,
  HealthCheckService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottling } from '@/common/decorators/skip-throttling.decorator';
import type { Env } from '@/config/env.validation';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { RedisHealthIndicator } from './redis.health';

const MAX_HEAP_BYTES = 300 * 1024 * 1024;

@ApiTags('Health')
@Public()
@SkipThrottling()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
    private readonly disk: DiskHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Check database, Redis, memory and disk' })
  async check() {
    const { details: _details, ...result } = await this.health.check([
      () => this.db.pingCheck('database'),
      () => this.redis.isHealthy('redis'),
      () => this.memory.checkHeap('memory_heap', MAX_HEAP_BYTES),
      // The volume the app writes logs and uploads to.
      () =>
        this.disk.checkStorage('disk', {
          path: process.cwd(),
          thresholdPercent: this.config.get('HEALTH_DISK_THRESHOLD', {
            infer: true,
          }),
        }),
    ]);
    return result;
  }
}
