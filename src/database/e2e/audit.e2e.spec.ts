import { rm, writeFile } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import { auditContext } from '@/database/audit/audit.context';
import { File } from '@/modules/file/entities/file.entity';
import { UPLOADS_ROOT } from '@/modules/file/file-storage';
import { FileService } from '@/modules/file/file.service';
import { User } from '@/modules/users/entities/user.entity';
import { UsersService } from '@/modules/users/users.service';
import { createE2eApp, E2eApp } from '@/test/e2e-app';
import { seedUser } from '@/test/e2e-users';

jest.setTimeout(60_000);

interface AuditRow {
  createdBy: number | null;
  updatedBy: number | null;
  deletedBy: number | null;
  recoveredBy: number | null;
  deletedAt: Date | null;
  recoveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const as = <T>(userId: number | null, fn: () => Promise<T>) =>
  auditContext.run({ userId }, fn);

describe('audit trail at the database level (e2e)', () => {
  let e2e: E2eApp;
  let alice: User;
  let bob: User;

  beforeAll(async () => {
    e2e = await createE2eApp();
    alice = await seedUser(e2e.dataSource);
    bob = await seedUser(e2e.dataSource);
  });
  afterAll(() => e2e?.close());

  const files = () => e2e.dataSource.getRepository(File);

  /** Raw column values, bypassing entity mapping and the soft-delete filter. */
  const row = async (table: string, id: number): Promise<AuditRow> => {
    const [result] = await e2e.dataSource.query<AuditRow[]>(
      `SELECT createdBy, updatedBy, deletedBy, recoveredBy, deletedAt, recoveredAt, createdAt, updatedAt FROM ${table} WHERE id = ?`,
      [id],
    );
    return result;
  };

  const newFile = (url = '/uploads/x.txt') =>
    as(alice.id, () => files().save(files().create({ url })));

  describe('write paths', () => {
    it('save() of a new entity stamps createdBy, updatedBy and both timestamps', async () => {
      const file = await newFile();
      const stored = await row('files', file.id);
      expect(stored).toMatchObject({
        createdBy: alice.id,
        updatedBy: alice.id,
      });
      expect(stored.createdAt).toBeInstanceOf(Date);
      expect(stored.updatedAt).toBeInstanceOf(Date);
    });

    it('insert() with plain values stamps createdBy and updatedBy', async () => {
      const result = await as(bob.id, () =>
        files().insert({ url: '/uploads/y.txt' }),
      );
      const id = (result.identifiers[0] as { id: number }).id;
      expect(await row('files', id)).toMatchObject({
        createdBy: bob.id,
        updatedBy: bob.id,
      });
    });

    it('save() of an existing entity and update() stamp updatedBy only', async () => {
      const file = await newFile();

      await as(bob.id, () =>
        files().update(file.id, { url: '/uploads/v2.txt' }),
      );
      expect(await row('files', file.id)).toMatchObject({
        createdBy: alice.id,
        updatedBy: bob.id,
      });

      file.url = '/uploads/v3.txt';
      await as(alice.id, () => files().save(file));
      expect((await row('files', file.id)).updatedBy).toBe(alice.id);
    });

    it('timestamps never go backwards: updatedAt and deletedAt are >= createdAt', async () => {
      // Same-second writes are what used to produce updatedAt < createdAt.
      for (let i = 0; i < 5; i++) {
        const file = await newFile();
        await as(bob.id, () =>
          files().update(file.id, { url: `/uploads/t${i}.txt` }),
        );
        await as(bob.id, () => files().softRemove(file));
        const stored = await row('files', file.id);
        expect(stored.updatedAt.getTime()).toBeGreaterThanOrEqual(
          stored.createdAt.getTime(),
        );
        expect(stored.deletedAt!.getTime()).toBeGreaterThanOrEqual(
          stored.createdAt.getTime(),
        );
      }
    });

    it('writes outside a request stamp nothing', async () => {
      const file = await files().save(
        files().create({ url: '/uploads/system.txt' }),
      );
      expect(await row('files', file.id)).toMatchObject({
        createdBy: null,
        updatedBy: null,
      });
    });

    it('softRemove() sets deletedAt/deletedBy and hides the row from finds', async () => {
      const file = await newFile();
      const removed = await as(bob.id, () => files().softRemove(file));

      expect(removed.deletedBy).toEqual({ id: bob.id });
      const stored = await row('files', file.id);
      expect(stored.deletedAt).not.toBeNull();
      expect(stored.deletedBy).toBe(bob.id);
      expect(await files().findOneBy({ id: file.id })).toBeNull();
      expect(
        await files().findOne({ where: { id: file.id }, withDeleted: true }),
      ).not.toBeNull();
    });

    it('recover() sets recoveredAt/recoveredBy and clears deletedAt/deletedBy', async () => {
      const file = await newFile();
      await as(alice.id, () => files().softRemove(file));
      await as(bob.id, () => files().recover(file));

      const stored = await row('files', file.id);
      expect(stored).toMatchObject({
        deletedAt: null,
        deletedBy: null,
        recoveredBy: bob.id,
      });
      expect(stored.recoveredAt).toBeInstanceOf(Date);
    });

    it('softDelete() and restore() are rejected so nothing escapes the audit', async () => {
      const file = await newFile();
      await expect(
        as(alice.id, () => files().softDelete(file.id)),
      ).rejects.toThrow('use softRemove(entity) instead of softDelete()');
      await expect(
        as(alice.id, () => files().restore(file.id)),
      ).rejects.toThrow('use recover(entity) instead of restore()');
      expect((await row('files', file.id)).deletedAt).toBeNull();
    });
  });

  describe('BaseService and relations', () => {
    it('UsersService.softRemove/recover/hardRemove go through the same audit', async () => {
      const users = e2e.app.get(UsersService);
      const target = await seedUser(e2e.dataSource);

      await as(alice.id, () => users.softRemove(target.id));
      expect((await row('users', target.id)).deletedBy).toBe(alice.id);

      await as(bob.id, () => users.recover(target.id));
      expect(await row('users', target.id)).toMatchObject({
        deletedBy: null,
        recoveredBy: bob.id,
      });

      await as(alice.id, () => users.hardRemove(target.id));
      expect(await row('users', target.id)).toBeUndefined();
    });

    it('deleting the acting user sets their audit references to NULL', async () => {
      const actor = await seedUser(e2e.dataSource);
      const file = await as(actor.id, () =>
        files().save(files().create({ url: '/uploads/z.txt' })),
      );

      await e2e.dataSource.getRepository(User).delete(actor.id);
      expect(await row('files', file.id)).toMatchObject({
        createdBy: null,
        updatedBy: null,
      });
    });
  });

  describe('FileService with real files', () => {
    const folder = join(UPLOADS_ROOT, 'e2e-test');
    afterAll(() => rm(folder, { recursive: true, force: true }));

    const multerFile = async (
      name: string,
      bytes: Buffer,
      mimetype: string,
    ) => {
      const path = join(folder, name);
      await import('fs/promises').then((fs) =>
        fs.mkdir(folder, { recursive: true }),
      );
      await writeFile(path, bytes);
      return { path, mimetype, size: bytes.length } as Express.Multer.File;
    };
    const png = () =>
      sharp({
        create: { width: 40, height: 20, channels: 3, background: '#336699' },
      })
        .png()
        .toBuffer();
    const rules = {
      allowedMimes: ['image/png', 'image/jpeg'],
      maxSize: 1024 * 1024,
    };

    it('stores, converts and resizes an image, recording who uploaded it', async () => {
      const fileService = e2e.app.get(FileService);
      const upload = await multerFile('a.png', await png(), 'image/png');

      const saved = await as(alice.id, () =>
        fileService.upload(upload, {
          ...rules,
          resize: { width: 10, height: 10 },
          convert: { format: 'webp' },
        }),
      );

      expect(saved.url).toMatch(/^\/uploads\/e2e-test\/a\.webp$/);
      const meta = await sharp(upload.path).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 10, height: 10 });
      expect((await row('files', saved.id)).createdBy).toBe(alice.id);
    });

    it('rejects disallowed types, oversized files and non-image bytes', async () => {
      const fileService = e2e.app.get(FileService);
      const text = await multerFile(
        'b.png',
        Buffer.from('not an image'),
        'image/png',
      );

      await expect(
        fileService.upload({ ...text, mimetype: 'text/html' }, rules),
      ).rejects.toThrow('File type not allowed');
      await expect(
        fileService.upload({ ...text, size: rules.maxSize + 1 }, rules),
      ).rejects.toThrow('File too large');
      await expect(
        fileService.upload(text, { ...rules, convert: { format: 'webp' } }),
      ).rejects.toThrow('File is not a valid image');
    });

    it('delete() removes the file from disk and the row', async () => {
      const fileService = e2e.app.get(FileService);
      const upload = await multerFile('c.png', await png(), 'image/png');
      const saved = await fileService.upload(upload, rules);

      await fileService.delete(saved.id);
      expect(await row('files', saved.id)).toBeUndefined();
      await expect(
        import('fs/promises').then((fs) => fs.access(upload.path)),
      ).rejects.toThrow();
      await expect(fileService.delete(saved.id)).rejects.toThrow('not found');
    });
  });
});
