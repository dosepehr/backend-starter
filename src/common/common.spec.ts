import {
  CallHandler,
  HttpStatus,
  InternalServerErrorException,
  RequestTimeoutException,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { THROTTLER_SKIP } from '@nestjs/throttler/dist/throttler.constants';
import { Expose } from 'class-transformer';
import { validate } from 'class-validator';
import { EventEmitter } from 'events';
import { mkdtemp, readdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { lastValueFrom, of, throwError, timer } from 'rxjs';
import { map } from 'rxjs/operators';
import { throttlerConfig } from '@/config/throttler.config';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { silentLogger } from '@/test/redis-cache';
import { httpContext, paramDecoratorFactory } from '@/test/param-decorator';
import { ClientInfo } from './decorators/client-info.decorator';
import {
  RequestTimeout,
  TIMEOUT_KEY,
} from './decorators/request-timeout.decorator';
import { RESPONSE_MESSAGE_KEY } from './decorators/response-message.decorator';
import { SkipThrottling } from './decorators/skip-throttling.decorator';
import { TooManyRequestsException } from './exceptions/too-many-requests.exception';
import { CleanupUploadsInterceptor } from './interceptors/cleanup-uploads.interceptor';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { TimeoutInterceptor } from './interceptors/timeout.interceptor';
import { AccessLogMiddleware } from './middlewares/access-log.middleware';
import { PaginatedResult } from './responses/paginated-result';
import {
  hashPassword,
  safeEqual,
  sha256,
  verifyPassword,
  verifyPasswordConstantTime,
} from './utils/hash';
import { IsEqualTo } from './validators/is-equal-to.validator';

const handlerOf = (value: unknown): CallHandler => ({
  handle: () => (value instanceof Error ? throwError(() => value) : of(value)),
});

describe('hash utils', () => {
  it('hashes and verifies passwords', async () => {
    const hash = await hashPassword('Secret-1!');
    expect(hash).toMatch(/^\$2b\$12\$/);
    await expect(verifyPassword('Secret-1!', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong', hash)).resolves.toBe(false);
  });

  it('constant-time variant is false without a hash, even for "matching" input', async () => {
    await expect(
      verifyPasswordConstantTime('anything', undefined),
    ).resolves.toBe(false);
    const hash = await hashPassword('Secret-1!');
    await expect(verifyPasswordConstantTime('Secret-1!', hash)).resolves.toBe(
      true,
    );
  });

  it('sha256 and safeEqual', () => {
    expect(sha256('a')).toHaveLength(64);
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('IsEqualTo', () => {
  class Dto {
    password: string;

    @IsEqualTo('password')
    confirm: string;
  }

  it('passes when equal and fails with a default message otherwise', async () => {
    const ok = Object.assign(new Dto(), { password: 'a', confirm: 'a' });
    const bad = Object.assign(new Dto(), { password: 'a', confirm: 'b' });
    expect(await validate(ok)).toHaveLength(0);
    const [error] = await validate(bad);
    expect(error.constraints).toEqual({
      isEqualTo: 'confirm must match password',
    });
  });
});

describe('ResponseInterceptor', () => {
  class Item {
    @Expose()
    id = 1;

    secret = 'hidden';
  }

  const reflector = new Reflector();
  const run = (body: unknown, message?: string) => {
    jest.spyOn(reflector, 'get').mockReturnValueOnce(message);
    return lastValueFrom(
      new ResponseInterceptor(reflector).intercept(
        httpContext({}),
        handlerOf(body),
      ),
    );
  };

  it('wraps data with the route message, sending only @Expose() fields', async () => {
    await expect(run(new Item(), 'Done')).resolves.toEqual({
      status: true,
      message: 'Done',
      data: { id: 1 },
    });
  });

  it('serialises arrays and keeps plain objects whole', async () => {
    await expect(run([new Item()])).resolves.toEqual({
      status: true,
      data: [{ id: 1 }],
    });
    await expect(run({ a: 1 })).resolves.toEqual({
      status: true,
      data: { a: 1 },
    });
    await expect(run('text')).resolves.toEqual({ status: true, data: 'text' });
  });

  it('omits data for empty results', async () => {
    await expect(run(undefined)).resolves.toEqual({ status: true });
    await expect(run(null)).resolves.toEqual({ status: true });
  });

  it('turns a PaginatedResult into data + meta', async () => {
    const meta = {
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    };
    await expect(run(new PaginatedResult([new Item()], meta))).resolves.toEqual(
      {
        status: true,
        data: [{ id: 1 }],
        meta,
      },
    );
  });

  it('passes files through untouched', async () => {
    const file = new StreamableFile(Buffer.from('x'));
    await expect(run(file)).resolves.toBe(file);
  });
});

describe('TimeoutInterceptor', () => {
  const reflector = new Reflector();
  const interceptor = new TimeoutInterceptor(reflector);

  it('fails slow handlers with 408, using @RequestTimeout() when set', async () => {
    class Controller {
      @RequestTimeout(10)
      slow() {}
    }
    expect(Reflect.getMetadata(TIMEOUT_KEY, Controller.prototype.slow)).toBe(
      10,
    );
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(10);

    const slow: CallHandler = {
      handle: () => timer(50).pipe(map(() => 'late')),
    };
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({}), slow)),
    ).rejects.toBeInstanceOf(RequestTimeoutException);
  });

  it('passes results and other errors through', async () => {
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({}), handlerOf('ok'))),
    ).resolves.toBe('ok');
    const boom = new Error('boom');
    await expect(
      lastValueFrom(interceptor.intercept(httpContext({}), handlerOf(boom))),
    ).rejects.toBe(boom);
  });
});

describe('CleanupUploadsInterceptor', () => {
  const interceptor = new CleanupUploadsInterceptor();
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), 'uploads-'))));

  const fileAt = async (name: string) => {
    const path = join(dir, name);
    await writeFile(path, 'x');
    return { path } as Express.Multer.File;
  };

  it('deletes every stored file when the request fails', async () => {
    const request = {
      file: await fileAt('single'),
      files: { avatar: [await fileAt('a')], gallery: [await fileAt('b')] },
    };
    await expect(
      lastValueFrom(
        interceptor.intercept(
          httpContext(request),
          handlerOf(new Error('fail')),
        ),
      ),
    ).rejects.toThrow('fail');
    await expect(readdir(dir)).resolves.toEqual([]);
  });

  it('handles array uploads and memory-storage files without a path', async () => {
    const request = {
      files: [await fileAt('c'), { buffer: Buffer.from('x') }],
    };
    await expect(
      lastValueFrom(
        interceptor.intercept(
          httpContext(request),
          handlerOf(new Error('fail')),
        ),
      ),
    ).rejects.toThrow('fail');
    await expect(readdir(dir)).resolves.toEqual([]);
  });

  it('keeps files when the request succeeds', async () => {
    const request = { file: await fileAt('kept') };
    await lastValueFrom(
      interceptor.intercept(httpContext(request), handlerOf('ok')),
    );
    await expect(readdir(dir)).resolves.toEqual(['kept']);
  });
});

describe('AccessLogMiddleware', () => {
  const finish = (statusCode: number, errorMessage?: string) => {
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const res = Object.assign(new EventEmitter(), {
      statusCode,
      locals: { errorMessage },
    });
    const next = jest.fn();
    new AccessLogMiddleware(logger as never).use(
      { method: 'GET', originalUrl: '/x', requestId: 'r1' } as never,
      res as never,
      next,
    );
    res.emit('finish');
    expect(next).toHaveBeenCalled();
    return logger;
  };

  it('logs 2xx as info, 4xx as warn with the error, 5xx as error', () => {
    expect(finish(200).log).toHaveBeenCalledWith(
      expect.stringMatching(/GET \/x → 200 .* reqId: r1$/),
      'HTTP',
    );
    expect(finish(404, 'Not found').warn).toHaveBeenCalledWith(
      expect.stringContaining('| Not found'),
      'HTTP',
    );
    expect(finish(500).error).toHaveBeenCalled();
  });
});

describe('param decorators', () => {
  it('ClientInfo reads ip and a truncated user agent, with fallbacks', () => {
    const factory = paramDecoratorFactory(ClientInfo);
    expect(
      factory(
        undefined,
        httpContext({
          ip: '1.2.3.4',
          headers: { 'user-agent': 'x'.repeat(300) },
        }),
      ),
    ).toEqual({
      ip: '1.2.3.4',
      userAgent: 'x'.repeat(255),
    });
    expect(factory(undefined, httpContext({ headers: {} }))).toEqual({
      ip: 'unknown',
      userAgent: 'unknown',
    });
  });

  it('CurrentUser returns request.user, and fails loudly on a public route', () => {
    const factory = paramDecoratorFactory(CurrentUser);
    expect(factory(undefined, httpContext({ user: { id: 1 } }))).toEqual({
      id: 1,
    });
    expect(() => factory(undefined, httpContext({}))).toThrow(
      InternalServerErrorException,
    );
  });
});

describe('metadata decorators', () => {
  it('SkipThrottling skips every configured throttler', () => {
    class Controller {
      @SkipThrottling()
      route() {}
    }
    const names = (
      throttlerConfig as { throttlers: { name: string }[] }
    ).throttlers.map((t) => t.name);
    for (const name of names) {
      expect(
        Reflect.getMetadata(THROTTLER_SKIP + name, Controller.prototype.route),
      ).toBe(true);
    }
    expect(RESPONSE_MESSAGE_KEY).toBe('response_message');
  });

  it('TooManyRequestsException defaults to 429 with an optional code', () => {
    const plain = new TooManyRequestsException();
    expect(plain.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(plain.message).toBe('Too many requests');
    expect(
      new TooManyRequestsException('x', { errorCode: 'C' }).errorCode,
    ).toBe('C');
  });

  it('silentLogger is inert', () => {
    expect(silentLogger.log('x')).toBeUndefined();
  });
});
