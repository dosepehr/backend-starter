import { AsyncLocalStorage } from 'async_hooks';
import type { User } from '@/modules/users/entities/user.entity';

export interface AuditContext {
  userId: number | null;
}

/** Per-request store holding the acting user; filled by AuditInterceptor. */
export const auditContext = new AsyncLocalStorage<AuditContext>();

/** The acting user as a relation reference (`{ id }`), or null outside a request. */
export function currentAuditUser(): User | null {
  const userId = auditContext.getStore()?.userId;
  return userId ? ({ id: userId } as User) : null;
}
