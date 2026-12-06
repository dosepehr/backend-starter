import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { unlink } from 'fs/promises';
import { from, Observable, throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

/** Every file multer stored for this request, whichever multer helper was used. */
function uploadedFiles(request: Request): Express.Multer.File[] {
  const files: Express.Multer.File[] = request.file ? [request.file] : [];

  if (Array.isArray(request.files)) {
    files.push(...request.files);
  } else if (request.files) {
    files.push(...Object.values(request.files).flat());
  }

  // Memory-storage files have no path and nothing to delete.
  return files.filter((file) => Boolean(file.path));
}

/** Deletes files written to disk by multer when the request ends in an error. */
@Injectable()
export class CleanupUploadsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();

    return next
      .handle()
      .pipe(
        catchError((error: unknown) =>
          from(
            Promise.allSettled(
              uploadedFiles(request).map((file) => unlink(file.path)),
            ),
          ).pipe(switchMap(() => throwError(() => error))),
        ),
      );
  }
}
