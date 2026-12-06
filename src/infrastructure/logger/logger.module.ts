import { Global, Module } from '@nestjs/common';
import { WinstonModule } from 'nest-winston';
import { loggerConfig } from '@/config/logger.config';
import { AppLogger } from './app-logger.service';

@Global()
@Module({
  imports: [WinstonModule.forRoot(loggerConfig)],
  providers: [AppLogger],
  exports: [AppLogger],
})
export class LoggerModule {}
