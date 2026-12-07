import { UnauthorizedException } from '@nestjs/common';
import type { ActionContext } from 'adminjs' with {
  'resolution-mode': 'import',
};
import { auditContext } from '@/database/audit/audit.context';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { adminAuthenticator, isAdmin, withAudit } from './admin-access';
import { FileResource } from './resources/file.resource';
import { buildUserResource } from './resources/user.resource';

const context = (currentAdmin?: Record<string, unknown>) =>
  ({ currentAdmin }) as unknown as ActionContext;

describe('admin access', () => {
  describe('isAdmin', () => {
    it('allows ADMIN sessions only', () => {
      expect(isAdmin(context({ role: UserRole.ADMIN }))).toBe(true);
      expect(isAdmin(context({ role: UserRole.USER }))).toBe(false);
      expect(isAdmin(context())).toBe(false);
    });
  });

  describe('withAudit', () => {
    it('runs the action as the logged-in admin', async () => {
      const handler = jest.fn(() =>
        Promise.resolve(auditContext.getStore()?.userId),
      );
      const audited = withAudit(handler);

      await expect(
        audited({} as never, {}, context({ id: '7' })),
      ).resolves.toBe(7);
      await expect(audited({} as never, {}, context())).resolves.toBeNull();
      expect(handler).toHaveBeenCalledTimes(2);
    });
  });

  describe('adminAuthenticator', () => {
    const userWith = (role: UserRole) =>
      Object.assign(new User(), { id: 5, mobile: '09120000000', role });

    it('returns the session for an ADMIN', async () => {
      const authenticate = adminAuthenticator({
        validateCredentials: () => Promise.resolve(userWith(UserRole.ADMIN)),
      });
      await expect(authenticate('09120000000', 'pw')).resolves.toEqual({
        id: '5',
        email: '09120000000',
        role: UserRole.ADMIN,
      });
    });

    it('refuses non-admins and failed or locked logins', async () => {
      const user = adminAuthenticator({
        validateCredentials: () => Promise.resolve(userWith(UserRole.USER)),
      });
      const wrong = adminAuthenticator({
        validateCredentials: () => Promise.reject(new UnauthorizedException()),
      });
      await expect(user('m', 'p')).resolves.toBeNull();
      await expect(wrong('m', 'p')).resolves.toBeNull();
    });

    it('rethrows unexpected errors', async () => {
      const broken = adminAuthenticator({
        validateCredentials: () => Promise.reject(new Error('db down')),
      });
      await expect(broken('m', 'p')).rejects.toThrow('db down');
    });
  });

  describe('resources', () => {
    it('users: audited edit, no create or delete from the panel', async () => {
      const editHandler = jest.fn(() =>
        Promise.resolve(auditContext.getStore()),
      );
      const { resource, options } = buildUserResource(editHandler);
      const { actions, properties } = options;

      expect(resource).toBe(User);
      expect(properties!.password).toEqual({ isVisible: false });
      expect(actions!.new!.isAccessible).toBe(false);
      expect(actions!.delete!.isAccessible).toBe(false);

      const edit = actions!.edit!.handler as (
        ...args: unknown[]
      ) => Promise<unknown>;
      await expect(edit({}, {}, context({ id: '3' }))).resolves.toEqual({
        userId: 3,
      });
    });

    it('files: read-only', () => {
      const { actions } = FileResource.options;
      for (const action of ['new', 'edit', 'delete', 'bulkDelete'] as const) {
        expect(actions![action]!.isAccessible).toBe(false);
      }
    });
  });
});
