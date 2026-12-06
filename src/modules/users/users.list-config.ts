import { AUDIT_RELATIONS } from '@/database/auditable.entity';
import { ListConfig } from '@/database/query/list-config.interface';
import { User } from './entities/user.entity';

export const USER_LIST_CONFIG: ListConfig<User> = {
  filterableFields: [
    { field: 'role', type: 'string' },
    { field: 'email', type: 'string', nullable: true },
    { field: 'createdAt', type: 'date' },
    { field: 'deletedAt', type: 'date', nullable: true },
  ],
  searchableFields: ['name', 'mobile', 'email'],
  orderableFields: ['id', 'name', 'createdAt'],
  defaultOrdering: '-createdAt',
  relations: AUDIT_RELATIONS,
};
