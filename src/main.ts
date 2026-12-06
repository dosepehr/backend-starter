import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { AppModule } from './app.module';
import type { Env } from './config/env.validation';
import { configureHttp } from './config/http.config';
import { setupSwagger, SWAGGER_PATH } from './config/swagger.config';
import { ADMIN_ROOT_PATH } from './infrastructure/admin/admin.module';
import { AppLogger } from './infrastructure/logger/app-logger.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  configureHttp(app, config);

  // Routes live under /api/v1/… (URI versioning, default version 1).
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  const swaggerEnabled = config.get('SWAGGER_ENABLED', { infer: true });
  if (swaggerEnabled) setupSwagger(app);

  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port);

  const logger = app.get(AppLogger);
  const url = `http://localhost:${port}`;
  logger.log(
    `Environment : ${config.get('NODE_ENV', { infer: true })}`,
    'Bootstrap',
  );
  logger.log(`API         : ${url}/api/v1`, 'Bootstrap');
  logger.log(`Admin       : ${url}${ADMIN_ROOT_PATH}`, 'Bootstrap');
  if (swaggerEnabled)
    logger.log(`Swagger     : ${url}/${SWAGGER_PATH}`, 'Bootstrap');
}

void bootstrap();
