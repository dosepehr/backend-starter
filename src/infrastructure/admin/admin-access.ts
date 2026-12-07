import type { ActionContext, ActionHandler, CurrentAdmin } from 'adminjs' with {
  'resolution-mode': 'import',
};
import { HttpException } from '@nestjs/common';
import { auditContext } from '@/database/audit/audit.context';
import type { AuthService } from '@/modules/auth/services/auth.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** `isAccessible` for AdminJS actions: only ADMIN sessions. */
export const isAdmin = ({ currentAdmin }: ActionContext): boolean =>
  currentAdmin?.role === UserRole.ADMIN;

/**
 * Runs an AdminJS action as the logged-in admin for the audit trail.
 * AdminJS is a plain Express router, so AuditInterceptor never sees its
 * requests; without this, panel edits would leave updatedBy untouched.
 */
export const withAudit =
  <T>(handler: ActionHandler<T>): ActionHandler<T> =>
  (request, response, context) =>
    auditContext.run({ userId: Number(context.currentAdmin?.id) || null }, () =>
      handler(request, response, context),
    );

/**
 * AdminJS login: mobile + password through the same check and lockout as the
 * API login, and ADMIN role only. Returns null for any refusal, which AdminJS
 * shows as "invalid credentials".
 */
export const adminAuthenticator =
  (authService: Pick<AuthService, 'validateCredentials'>) =>
  async (mobile: string, password: string): Promise<CurrentAdmin | null> => {
    try {
      const user = await authService.validateCredentials(mobile, password);
      return user.role === UserRole.ADMIN
        ? { id: String(user.id), email: user.mobile, role: user.role }
        : null;
    } catch (error: unknown) {
      // Wrong credentials or locked out.
      if (error instanceof HttpException) return null;
      throw error;
    }
  };
