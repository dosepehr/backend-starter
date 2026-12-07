import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { rm } from 'fs/promises';
import { join } from 'path';
import { SAFE_EXTENSIONS, UPLOADS_ROOT, uploadTo } from './file-storage';

type Callback = (error: Error | null, value?: unknown) => void;

interface DiskStorage {
  getDestination: (
    req: Request,
    file: Express.Multer.File,
    cb: Callback,
  ) => void;
  getFilename: (req: Request, file: Express.Multer.File, cb: Callback) => void;
}

const run = (fn: (cb: Callback) => void) =>
  new Promise<unknown>((resolve, reject) =>
    fn((error, value) => (error ? reject(error) : resolve(value))),
  );

describe('uploadTo', () => {
  const rules = { allowedMimes: ['image/png'], maxSize: 1234 };
  // uploadTo() creates its folder, so use one this test removes afterwards.
  const options = uploadTo('unit-storage', rules);
  afterAll(() =>
    rm(join(UPLOADS_ROOT, 'unit-storage'), { recursive: true, force: true }),
  );
  const storage = options.storage as DiskStorage;
  const file = (mimetype: string, originalname = 'evil.html') =>
    ({ mimetype, originalname }) as Express.Multer.File;

  it('writes into the folder under uploads/ with the size limit', async () => {
    expect(options.limits).toEqual({ fileSize: 1234 });
    await expect(
      run((cb) => storage.getDestination({} as Request, file('image/png'), cb)),
    ).resolves.toBe(join(UPLOADS_ROOT, 'unit-storage'));
  });

  it('names files randomly, with the extension taken from the MIME type', async () => {
    const name = (await run((cb) =>
      storage.getFilename({} as Request, file('image/png', 'evil.html'), cb),
    )) as string;
    expect(name).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(SAFE_EXTENSIONS['image/png']).toBe('.png');
  });

  it('gives unknown MIME types no extension at all', async () => {
    const name = (await run((cb) =>
      storage.getFilename({} as Request, file('text/html'), cb),
    )) as string;
    expect(name).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects disallowed types before anything is written', async () => {
    const filter = (mimetype: string) =>
      run((cb) => options.fileFilter!({} as Request, file(mimetype), cb));
    await expect(filter('image/png')).resolves.toBe(true);
    await expect(filter('text/html')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
