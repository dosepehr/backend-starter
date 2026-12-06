import type { ResourceWithOptions } from 'adminjs' with {
  'resolution-mode': 'import',
};
import { File } from '@/modules/file/entities/file.entity';
import { isAdmin } from '../admin-access';

export const FileResource: ResourceWithOptions = {
  resource: File,
  options: {
    navigation: { name: 'Media', icon: 'Image' },
    listProperties: ['id', 'url', 'createdAt'],
    showProperties: ['id', 'url', 'createdAt'],
    filterProperties: ['url', 'createdAt'],
    actions: {
      list: { isAccessible: isAdmin },
      show: { isAccessible: isAdmin },
      new: { isAccessible: false },
      edit: { isAccessible: false },
      delete: { isAccessible: false },
      bulkDelete: { isAccessible: false },
    },
  },
};
