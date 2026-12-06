import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import type { Response } from 'express';
import helmet from 'helmet';
import { UPLOADS_ROOT } from '@/modules/file/file-storage';
import type { Env } from './env.validation';

/** Express-level setup: proxy trust, query parsing, security headers, CORS, static uploads. */
export function configureHttp(
  app: NestExpressApplication,
  config: ConfigService<Env, true>,
): void {
  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy > 0) app.set('trust proxy', trustProxy);

  // Express 5 defaults to the "simple" parser, which would turn
  // `?createdAt[$gte]=…` into a flat key instead of the nested object the
  // list filters expect.
  app.set('query parser', 'extended');

  app.use(
    helmet({
      contentSecurityPolicy: {
        // Relaxed for the Swagger UI and AdminJS pages; API responses are JSON.
        directives: {
          defaultSrc: [`'self'`],
          styleSrc: [`'self'`, `'unsafe-inline'`],
          scriptSrc: [`'self'`, 'https:', `'unsafe-inline'`],
          imgSrc: [`'self'`, 'data:', 'validator.swagger.io'],
          connectSrc: [`'self'`],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const origins = config
    .get('CORS_ORIGIN', { infer: true })
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const anyOrigin = origins.includes('*');
  app.enableCors({
    origin: anyOrigin ? '*' : origins,
    // Browsers refuse credentials with a wildcard origin.
    credentials: !anyOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
    exposedHeaders: ['X-Request-ID'],
  });

  app.use(compression());

  app.useStaticAssets(UPLOADS_ROOT, {
    prefix: '/uploads',
    index: false,
    dotfiles: 'deny',
    // Even if an uploaded file is HTML/SVG, it cannot run scripts here.
    setHeaders: (res: Response) => {
      res.setHeader('Content-Security-Policy', `default-src 'none'; sandbox`);
    },
  });
}
