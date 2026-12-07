import { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';

type Factory = (data: unknown, ctx: ExecutionContext) => unknown;

/** The factory behind a createParamDecorator() decorator, to call it directly in tests. */
export function paramDecoratorFactory(
  decorator: () => ParameterDecorator,
): Factory {
  class Probe {
    handler(@decorator() _value: unknown) {}
  }
  const args = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    Probe,
    'handler',
  ) as Record<string, { factory: Factory }>;
  return Object.values(args)[0].factory;
}

/** An ExecutionContext whose HTTP request/response are the given objects. */
export const httpContext = (request: object, response: object = {}) =>
  ({
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
    // Real targets, so Reflector lookups work (they find no metadata).
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
  }) as unknown as ExecutionContext;
