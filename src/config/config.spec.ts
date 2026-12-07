import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '@/app.setup';
import { DocsErrors } from '@/common/decorators/docs-errors.decorator';
import { DocsResponse } from '@/common/decorators/docs-response.decorator';
import { DocsList } from '@/database/query/docs-list.decorator';
import { ListQuery } from '@/database/query/list-query.decorator';
import { User } from '@/modules/users/entities/user.entity';
import { envSchema } from './env.validation';
import { loggerConfig } from './logger.config';

// Winston stores the formatted line under this symbol.
const MESSAGE = Symbol.for('message');

const REQUIRED_ENV = {
  CORS_ORIGIN: 'http://a.test',
  DB_HOST: 'localhost',
  DB_USERNAME: 'root',
  DB_PASSWORD: '',
  DB_NAME: 'app',
  JWT_SECRET: 'j'.repeat(32),
  ADMIN_SESSION_SECRET: 'a'.repeat(32),
};

describe('envSchema', () => {
  it('applies defaults and converts types', () => {
    const env = envSchema.parse({
      ...REQUIRED_ENV,
      PORT: '4000',
      DB_SYNCHRONIZE: '1',
    });
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      DB_PORT: 3306,
      DB_SYNCHRONIZE: true,
      SWAGGER_ENABLED: true,
      TRUST_PROXY: 0,
      HEALTH_DISK_THRESHOLD: 0.9,
      REDIS_KEY_PREFIX: 'app:',
    });
  });

  it('treats an empty REDIS_PASSWORD as not set', () => {
    const env = envSchema.parse({ ...REQUIRED_ENV, REDIS_PASSWORD: '' });
    expect(env.REDIS_PASSWORD).toBeUndefined();
  });

  it.each([
    ['a short JWT_SECRET', { JWT_SECRET: 'short' }],
    ['an unknown NODE_ENV', { NODE_ENV: 'staging' }],
    ['a non-numeric PORT', { PORT: 'abc' }],
    ['a flag that is not true/false/1/0', { DB_SYNCHRONIZE: 'yes' }],
    ['a disk threshold above 1', { HEALTH_DISK_THRESHOLD: '1.5' }],
    ['a missing DB_HOST', { DB_HOST: undefined }],
  ])('rejects %s', (_label, override) => {
    expect(envSchema.safeParse({ ...REQUIRED_ENV, ...override }).success).toBe(
      false,
    );
  });
});

describe('loggerConfig', () => {
  const format = () => {
    const transports = loggerConfig.transports as {
      format: { transform: (i: object) => unknown };
    }[];
    return transports[1].format; // File transport: no colours.
  };

  it('prints timestamp, level, context, message and stack', () => {
    const out = format().transform({
      level: 'error',
      message: 'boom',
      context: 'Test',
      stack: 'Error: boom\n  at x',
    }) as Record<symbol, string>;
    expect(out[MESSAGE]).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[error\] \[Test\] boom\nError: boom/,
    );
  });

  it("drops Nest's duplicate ExceptionsHandler entries", () => {
    expect(
      format().transform({
        level: 'error',
        message: 'x',
        context: 'ExceptionsHandler',
      }),
    ).toBe(false);
  });

  it('is silent under NODE_ENV=test', () => {
    expect(loggerConfig.silent).toBe(true);
  });
});

@Controller('demo')
class DemoController {
  @Get()
  @DocsList('Listed', User)
  @DocsErrors(400, { code: 404, description: 'Nothing here' })
  list(@ListQuery() _query: ListQuery) {
    return [];
  }

  @Get('one')
  @DocsResponse('Created', User, { status: 201 })
  one() {
    return null;
  }
}

describe('configureApp', () => {
  let app: INestApplication;
  let origin: string;

  const boot = async (env: Record<string, unknown>) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DemoController],
      providers: [{ provide: ConfigService, useValue: new ConfigService(env) }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    configureApp(app as NestExpressApplication);
    await app.listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  };
  afterEach(() => app?.close());

  it('serves Swagger with the documented envelopes, errors and list params', async () => {
    await boot({
      CORS_ORIGIN: 'http://a.test',
      TRUST_PROXY: 1,
      SWAGGER_ENABLED: true,
    });
    const doc = (await (await fetch(`${origin}/docs-json`)).json()) as {
      paths: Record<
        string,
        Record<
          string,
          {
            parameters: { name: string }[];
            responses: Record<string, { description: string }>;
          }
        >
      >;
      components: { securitySchemes: Record<string, unknown> };
    };

    const list = doc.paths['/api/v1/demo'].get;
    expect(list.parameters.map((p) => p.name)).toEqual(
      expect.arrayContaining([
        'page',
        'limit',
        'ordering',
        'search',
        'withDeleted',
      ]),
    );
    expect(list.responses['200'].description).toBe('Listed');
    expect(list.responses['404'].description).toBe('Nothing here');
    expect(doc.paths['/api/v1/demo/one'].get.responses['201'].description).toBe(
      'Created',
    );
    expect(doc.components.securitySchemes).toHaveProperty('access-token');
  });

  it('with CORS_ORIGIN=* allows any origin, without credentials', async () => {
    await boot({ CORS_ORIGIN: '*', TRUST_PROXY: 0, SWAGGER_ENABLED: false });
    const res = await fetch(`${origin}/api/v1/demo`, {
      headers: { origin: 'http://x.test' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    expect((await fetch(`${origin}/docs-json`)).status).toBe(404);
  });
});
