import { UserRole } from '@/modules/users/enums/user-role.enum';

/** `request.user` on authenticated routes. */
export interface AuthenticatedUser {
  id: number;
  /** Read from the database on every request, so role changes apply at once. */
  role: UserRole;
  sessionId: string;
}
