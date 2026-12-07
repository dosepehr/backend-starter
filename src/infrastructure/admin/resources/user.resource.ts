import type {
  ActionHandler,
  ActionResponse,
  ResourceWithOptions,
} from 'adminjs' with { 'resolution-mode': 'import' };
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { isAdmin, withAudit } from '../admin-access';

/** `editHandler` is AdminJS' default edit handler (ACTIONS.edit.handler). */
export const buildUserResource = (
  editHandler: ActionHandler<ActionResponse>,
): ResourceWithOptions => ({
  resource: User,
  options: {
    navigation: { name: 'Access', icon: 'User' },
    listProperties: ['id', 'name', 'mobile', 'role', 'createdAt'],
    showProperties: [
      'id',
      'name',
      'mobile',
      'email',
      'role',
      'createdAt',
      'updatedAt',
    ],
    editProperties: ['name', 'mobile', 'role'],
    filterProperties: ['name', 'mobile', 'role', 'createdAt'],
    properties: {
      password: { isVisible: false },
      role: {
        availableValues: Object.values(UserRole).map((role) => ({
          value: role,
          label: role.charAt(0) + role.slice(1).toLowerCase(),
        })),
      },
    },
    actions: {
      list: { isAccessible: isAdmin },
      show: { isAccessible: isAdmin },
      edit: { isAccessible: isAdmin, handler: withAudit(editHandler) },
      // Users sign up through the API (a password hash is required);
      // deletion goes through DELETE /api/v1/users/:id (soft delete + audit).
      new: { isAccessible: false },
      delete: { isAccessible: false },
      bulkDelete: { isAccessible: false },
    },
  },
});
