import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { randomUUID } from 'crypto';
import { diskStorage } from 'multer';
import { join } from 'path';
import { UploadRules } from './interfaces/upload-options.interface';

/** Where uploads are written; served read-only at /uploads (see http.config.ts). */
export const UPLOADS_ROOT = join(process.cwd(), 'uploads');

/**
 * The only MIME types that get a file extension. The extension decides how
 * /uploads serves a file, so it must never come from the client's filename:
 * `evil.html` labelled `image/png` would otherwise be served as HTML.
 */
export const SAFE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
};

/**
 * Multer options for `FileInterceptor('file', uploadTo('avatars', rules))`.
 * Rejects disallowed types and sizes before anything is written to disk.
 */
export function uploadTo(folder: string, rules: UploadRules): MulterOptions {
  return {
    storage: diskStorage({
      destination: join(UPLOADS_ROOT, folder),
      filename: (_req, file, cb) =>
        cb(null, `${randomUUID()}${SAFE_EXTENSIONS[file.mimetype] ?? ''}`),
    }),
    limits: { fileSize: rules.maxSize },
    fileFilter: (_req, file, cb) => {
      if (rules.allowedMimes.includes(file.mimetype)) return cb(null, true);
      cb(
        new BadRequestException(
          `File type not allowed. Allowed: ${rules.allowedMimes.join(', ')}`,
        ),
        false,
      );
    },
  };
}
