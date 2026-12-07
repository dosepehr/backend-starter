import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { Env } from './config/env.validation';
import { configureHttp } from './config/http.config';
import { setupSwagger } from './config/swagger.config';

/** Everything main.ts applies to the app before listening; shared with the e2e tests. */
export function configureApp(
  app: NestExpressApplication,
): ConfigService<Env, true> {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  configureHttp(app, config);

  // Routes live under /api/v1/… (URI versioning, default version 1).
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  if (config.get('SWAGGER_ENABLED', { infer: true })) setupSwagger(app);
  return config;
}
