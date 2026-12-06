import type { ActionContext } from 'adminjs' with {
  'resolution-mode': 'import',
};
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** `isAccessible` for AdminJS actions: only ADMIN sessions. */
export const isAdmin = ({ currentAdmin }: ActionContext): boolean =>
  currentAdmin?.role === UserRole.ADMIN;
