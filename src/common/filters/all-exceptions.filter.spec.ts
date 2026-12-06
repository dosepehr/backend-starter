import {
  ArgumentsHost,
  BadRequestException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { IsInt, IsString } from 'class-validator';
import { QueryFailedError } from 'typeorm';
import { silentLogger } from '@/test/redis-cache';
import { VALIDATION_OPTIONS } from '../pipes/validation.pipe';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown) {
  const response = {
    locals: {} as Record<string, unknown>,
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  const request = { requestId: 'req-1', method: 'GET', originalUrl: '/x' };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  new AllExceptionsFilter(silentLogger).catch(exception, host);
  return response;
}

class Dto {
  @IsString()
  name: string;

  @IsInt()
  age: number;
}

describe('AllExceptionsFilter', () => {
  it('uses the explicit error code when given', () => {
    const res = run(
      new NotFoundException('User not found', { errorCode: 'USER_NOT_FOUND' }),
    );
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({
      status: false,
      code: 'USER_NOT_FOUND',
      message: 'User not found',
      requestId: 'req-1',
    });
  });

  it('falls back to the HTTP status name as code', () => {
    expect(run(new NotFoundException('Nope')).body).toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('turns grouped validation errors into an errors map', async () => {
    const error: unknown = await new ValidationPipe(VALIDATION_OPTIONS)
      .transform({ name: 1 }, { type: 'body', metatype: Dto })
      .catch((e: unknown) => e);

    const res = run(error);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Validation failed',
      errors: {
        name: [expect.any(String)],
        age: [expect.any(String)],
      },
    });
  });

  it('keeps an explicit message alongside field errors', () => {
    const res = run(
      new BadRequestException({
        message: 'Old password is incorrect',
        errors: { oldPassword: ['Old password is incorrect'] },
      }),
    );
    expect(res.body).toMatchObject({
      message: 'Old password is incorrect',
      errors: { oldPassword: ['Old password is incorrect'] },
    });
  });

  it('maps duplicate-key DB errors to 409', () => {
    const error = new QueryFailedError('INSERT', [], {
      code: 'ER_DUP_ENTRY',
    } as unknown as Error);
    expect(run(error).statusCode).toBe(409);
  });

  it('never leaks the message of an unexpected error', () => {
    const res = run(new Error('connect ECONNREFUSED 10.0.0.5:3306'));
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
    expect(res.body).toMatchObject({ message: 'Internal server error' });
  });
});
