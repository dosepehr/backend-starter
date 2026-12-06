import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { unlink, writeFile } from 'fs/promises';
import { relative, resolve, sep } from 'path';
import sharp from 'sharp';
import { Repository } from 'typeorm';
import { AppLogger } from '@/infrastructure/logger/app-logger.service';
import { File } from './entities/file.entity';
import { UPLOADS_ROOT } from './file-storage';
import { UploadOptions } from './interfaces/upload-options.interface';

/**
 * Records files that multer has already written to disk (see `uploadTo()`),
 * optionally resizing/converting images first. On error,
 * CleanupUploadsInterceptor deletes the files of the failed request.
 */
@Injectable()
export class FileService {
  constructor(
    @InjectRepository(File)
    private readonly fileRepository: Repository<File>,
    private readonly logger: AppLogger,
  ) {}

  async upload(
    file: Express.Multer.File,
    options: UploadOptions,
  ): Promise<File> {
    this.validate(file, options);

    if (options.resize || options.convert) {
      await this.process(file, options);
    }

    const url = `/${relative(process.cwd(), file.path).split(sep).join('/')}`;
    return this.fileRepository.save(this.fileRepository.create({ url }));
  }

  uploadMany(
    files: Express.Multer.File[],
    options: UploadOptions,
  ): Promise<File[]> {
    return Promise.all(files.map((file) => this.upload(file, options)));
  }

  async delete(id: number): Promise<void> {
    const file = await this.fileRepository.findOne({ where: { id } });
    if (!file) throw new NotFoundException(`File with ID ${id} not found`);

    const path = resolve(process.cwd(), `.${file.url}`);
    // Never delete outside the uploads folder, whatever the stored URL says.
    if (path.startsWith(UPLOADS_ROOT + sep)) {
      await unlink(path).catch((error: unknown) =>
        this.logger.warn(
          `Could not delete ${path}: ${error instanceof Error ? error.message : String(error)}`,
          FileService.name,
        ),
      );
    }

    await this.fileRepository.remove(file);
  }

  /** Repeats the multer checks, for files that did not come through uploadTo(). */
  private validate(file: Express.Multer.File, options: UploadOptions): void {
    if (!options.allowedMimes.includes(file.mimetype)) {
      throw new BadRequestException(
        `File type not allowed. Allowed: ${options.allowedMimes.join(', ')}`,
      );
    }
    if (file.size > options.maxSize) {
      throw new BadRequestException(
        `File too large. Max: ${options.maxSize / 1024 / 1024}MB`,
      );
    }
  }

  private async process(
    file: Express.Multer.File,
    options: UploadOptions,
  ): Promise<void> {
    let pipeline = sharp(file.path);

    if (options.resize) {
      const { width, height, fit = 'cover' } = options.resize;
      pipeline = pipeline.resize(width, height, { fit });
    }
    if (options.convert) {
      const { format, quality = 80 } = options.convert;
      pipeline = pipeline.toFormat(format, { quality });
    }

    // Also fails here (→ 400 via the caller) when the bytes are not an image.
    const buffer = await pipeline.toBuffer().catch(() => {
      throw new BadRequestException('File is not a valid image');
    });

    if (!options.convert) {
      await writeFile(file.path, buffer);
      return;
    }

    const originalPath = file.path;
    file.path = originalPath.replace(
      /(\.[^./\\]+)?$/,
      `.${options.convert.format}`,
    );
    await writeFile(file.path, buffer);
    if (file.path !== originalPath) await unlink(originalPath);
  }
}
