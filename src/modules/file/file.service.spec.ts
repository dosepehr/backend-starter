import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import { Repository } from 'typeorm';
import { File } from './entities/file.entity';
import { UPLOADS_ROOT } from './file-storage';
import { FileService } from './file.service';

describe('FileService (unit)', () => {
  const folder = join(UPLOADS_ROOT, 'unit-test');
  const rules = { allowedMimes: ['image/png'], maxSize: 1024 * 1024 };

  let repository: {
    create: jest.Mock;
    save: jest.Mock;
    findOne: jest.Mock;
    remove: jest.Mock;
  };
  let logger: { warn: jest.Mock };
  let service: FileService;

  beforeEach(async () => {
    await mkdir(folder, { recursive: true });
    repository = {
      create: jest.fn((data: Partial<File>) => Object.assign(new File(), data)),
      save: jest.fn((file: File) =>
        Promise.resolve(Object.assign(file, { id: 1 })),
      ),
      findOne: jest.fn(),
      remove: jest.fn(() => Promise.resolve()),
    };
    logger = { warn: jest.fn() };
    service = new FileService(
      repository as unknown as Repository<File>,
      logger as never,
    );
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const pngAt = async (name: string) => {
    const path = join(folder, name);
    const bytes = await sharp({
      create: { width: 20, height: 20, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    await writeFile(path, bytes);
    return {
      path,
      mimetype: 'image/png',
      size: bytes.length,
    } as Express.Multer.File;
  };

  it('stores the URL relative to the project, with forward slashes', async () => {
    const file = await pngAt('plain.png');
    const before = await readFile(file.path);
    const saved = await service.upload(file, rules);
    expect(saved.url).toBe('/uploads/unit-test/plain.png');
    // No resize/convert requested: the bytes are left alone.
    expect(await readFile(file.path)).toEqual(before);
  });

  it('resizes in place when no conversion is asked for', async () => {
    const file = await pngAt('resize.png');
    await service.upload(file, {
      ...rules,
      resize: { width: 5, height: 5, fit: 'fill' },
    });
    await expect(sharp(file.path).metadata()).resolves.toMatchObject({
      format: 'png',
      width: 5,
      height: 5,
    });
  });

  it('uploadMany records every file', async () => {
    const files = [await pngAt('m1.png'), await pngAt('m2.png')];
    await expect(service.uploadMany(files, rules)).resolves.toHaveLength(2);
    expect(repository.save).toHaveBeenCalledTimes(2);
  });

  it('delete never touches files outside uploads/, whatever the stored URL says', async () => {
    repository.findOne.mockResolvedValue(
      Object.assign(new File(), { id: 9, url: '/package.json' }),
    );
    await service.delete(9);
    await expect(
      readFile(join(process.cwd(), 'package.json')),
    ).resolves.toBeTruthy();
    expect(repository.remove).toHaveBeenCalled();
  });

  it('delete still removes the row when the file is already gone, logging a warning', async () => {
    repository.findOne.mockResolvedValue(
      Object.assign(new File(), {
        id: 9,
        url: '/uploads/unit-test/missing.png',
      }),
    );
    await service.delete(9);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Could not delete'),
      'FileService',
    );
    expect(repository.remove).toHaveBeenCalled();
  });
});
