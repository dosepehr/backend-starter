import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { httpContext } from '@/test/param-decorator';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { AuthService } from './services/auth.service';

describe('AuthService in production', () => {
  const service = () => {
    const users = {
      findByMobile: jest.fn().mockResolvedValue({ id: 1 }),
      getByMobile: jest.fn(),
    };
    const otp = { send: jest.fn().mockResolvedValue('123456') };
    return new AuthService(
      users as never,
      {} as never,
      otp as never,
      {} as never,
      new ConfigService({ NODE_ENV: 'production' }),
    );
  };

  it('never returns OTP codes in responses', async () => {
    const auth = service();
    await expect(auth.checkMobile('09120000000')).resolves.toEqual({
      action: 'login',
    });
    await expect(auth.forgotPassword('09120000000')).resolves.toEqual({});
  });
});

describe('AuthGuard', () => {
  it('lets @Public() routes through without looking at the token', async () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);
    const sessions = { authenticate: jest.fn() };
    const guard = new AuthGuard(reflector, sessions as never);

    await expect(guard.canActivate(httpContext({ headers: {} }))).resolves.toBe(
      true,
    );
    expect(sessions.authenticate).not.toHaveBeenCalled();
  });

  it('only accepts the Bearer scheme', async () => {
    const guard = new AuthGuard(new Reflector(), {
      authenticate: jest.fn(),
    } as never);
    await expect(
      guard.canActivate(
        httpContext({ headers: { authorization: 'Basic abc' } }),
      ),
    ).rejects.toMatchObject({ errorCode: 'TOKEN_MISSING' });
  });
});

describe('RolesGuard', () => {
  const guard = (roles?: UserRole[]) => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(roles);
    return new RolesGuard(reflector);
  };

  it('allows any authenticated user on routes without @Roles()', () => {
    expect(guard().canActivate(httpContext({}))).toBe(true);
    expect(guard([]).canActivate(httpContext({}))).toBe(true);
  });

  it('allows matching roles and forbids the rest', () => {
    const admins = guard([UserRole.ADMIN]);
    expect(
      admins.canActivate(httpContext({ user: { role: UserRole.ADMIN } })),
    ).toBe(true);
    expect(() =>
      admins.canActivate(httpContext({ user: { role: UserRole.USER } })),
    ).toThrow(ForbiddenException);
    expect(() => admins.canActivate(httpContext({}))).toThrow(
      ForbiddenException,
    );
  });
});
