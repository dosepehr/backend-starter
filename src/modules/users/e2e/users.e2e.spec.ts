import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { createE2eApp, E2eApp } from '@/test/e2e-app';
import {
  login,
  seedUser,
  TEST_PASSWORD,
  uniqueIdentity,
} from '@/test/e2e-users';

jest.setTimeout(60_000);

interface AuditUser {
  id: number;
  name: string;
}

interface UserRow {
  id: number;
  name: string;
  mobile: string;
  role: string;
  deletedAt: string | null;
  recoveredAt: string | null;
  createdBy: AuditUser | null;
  updatedBy: AuditUser | null;
  deletedBy: AuditUser | null;
  recoveredBy: AuditUser | null;
}

describe('users admin + audit trail (e2e)', () => {
  let e2e: E2eApp;
  let admin: { id: number; name: string; token: string };

  beforeAll(async () => {
    e2e = await createE2eApp();
    const seeded = await seedUser(e2e.dataSource, { role: UserRole.ADMIN });
    const { accessToken } = await login(e2e.http, seeded.mobile);
    admin = { id: seeded.id, name: seeded.name, token: accessToken };
  });
  afterAll(() => e2e?.close());

  const list = (query = '') =>
    e2e.http<UserRow[]>('GET', `/users${query}`, { token: admin.token });

  /** The single row matching a mobile (search is a "contains" match). */
  const rowOf = async (mobile: string, extra = '') => {
    const rows = (await list(`?search=${mobile}${extra}`)).body.data!;
    expect(rows).toHaveLength(1);
    return rows[0];
  };

  describe('access', () => {
    it('a USER gets 403 FORBIDDEN', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      const res = await e2e.http('GET', '/users', { token: accessToken });
      expect(res).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    });

    it('a role change applies on the next request, without a new token', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      await e2e.dataSource
        .getRepository(User)
        .update(user.id, { role: UserRole.ADMIN });

      expect(
        (await e2e.http('GET', '/users', { token: accessToken })).status,
      ).toBe(200);
    });
  });

  describe('list toolkit', () => {
    it('paginates with consistent meta', async () => {
      const res = await list('?page=1&limit=2');
      const meta = res.body.meta as Record<string, number | boolean>;
      expect(res.body.data!.length).toBeLessThanOrEqual(2);
      expect(meta.totalPages).toBe(Math.ceil(Number(meta.total) / 2));
      expect(meta.hasPrevPage).toBe(false);
    });

    it('filters, orders and combines operators', async () => {
      const admins = (await list('?role=ADMIN&ordering=-id')).body.data!;
      expect(admins.every((u) => u.role === 'ADMIN')).toBe(true);
      expect(admins.map((u) => u.id)).toEqual(
        [...admins.map((u) => u.id)].sort((a, b) => b - a),
      );

      const today = new Date().toISOString().slice(0, 10);
      expect(
        (await list(`?createdAt[$gte]=${today}`)).body.data!.length,
      ).toBeGreaterThan(0);
      expect(
        (await list('?createdAt[$between]=2000-01-01,2000-12-31')).body.data,
      ).toEqual([]);
      expect(
        (await list('?role=ADMIN&role=USER')).body.data!.length,
      ).toBeGreaterThan(0);
    });

    it('rejects bad parameters with 400', async () => {
      for (const query of [
        '?ordering=password',
        '?createdAt[$nope]=1',
        '?createdAt=yesterday',
        '?limit=500',
      ]) {
        expect((await list(query)).status).toBe(400);
      }
    });

    it('treats LIKE wildcards in search literally', async () => {
      expect((await list('?search=%25%25')).body.data).toEqual([]);
    });
  });

  describe('audit trail', () => {
    it('self-signup has createdBy null; a profile edit sets updatedBy to the user', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      const name = uniqueIdentity().name;
      await e2e.http('PATCH', '/auth/me', {
        token: accessToken,
        body: { name },
      });

      const row = await rowOf(user.mobile);
      expect(row.createdBy).toBeNull();
      expect(row.updatedBy).toEqual({ id: user.id, name });
    });

    it('soft delete sets deletedAt/deletedBy, hides the user and ends their sessions', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);

      const res = await e2e.http<UserRow>('DELETE', `/users/${user.id}`, {
        token: admin.token,
      });
      expect(res.status).toBe(200);
      expect(res.body.data!.deletedBy).toMatchObject({ id: admin.id });

      expect((await list(`?search=${user.mobile}`)).body.data).toEqual([]);
      const row = await rowOf(user.mobile, '&deletedAt=true');
      expect(row.deletedAt).not.toBeNull();
      expect(row.deletedBy).toEqual({ id: admin.id, name: admin.name });

      const me = await e2e.http('GET', '/auth/me', { token: accessToken });
      expect(me.body.code).toBe('SESSION_REVOKED');
      const relogin = await e2e.http('POST', '/auth/login', {
        body: { mobile: user.mobile, password: TEST_PASSWORD },
      });
      expect(relogin.body.code).toBe('INVALID_CREDENTIALS');
    });

    it("a deleted user's mobile still counts as taken", async () => {
      const user = await seedUser(e2e.dataSource);
      await e2e.http('DELETE', `/users/${user.id}`, { token: admin.token });
      const res = await e2e.http('POST', '/auth/signup/details', {
        body: {
          mobile: user.mobile,
          name: uniqueIdentity().name,
          password: TEST_PASSWORD,
        },
      });
      expect(res.body.code).toBe('MOBILE_TAKEN');
    });

    it('recover sets recoveredAt/recoveredBy, clears deletedAt/deletedBy, re-enables login', async () => {
      const user = await seedUser(e2e.dataSource);
      await e2e.http('DELETE', `/users/${user.id}`, { token: admin.token });

      const res = await e2e.http('PATCH', `/users/${user.id}/recover`, {
        token: admin.token,
      });
      expect(res.status).toBe(200);

      const row = await rowOf(user.mobile);
      expect(row).toMatchObject({
        deletedAt: null,
        deletedBy: null,
        recoveredBy: { id: admin.id, name: admin.name },
      });
      expect(row.recoveredAt).not.toBeNull();
      await expect(login(e2e.http, user.mobile)).resolves.toBeTruthy();
    });

    it('recovering a user that is not deleted → 400; unknown ids → 404', async () => {
      const user = await seedUser(e2e.dataSource);
      const notDeleted = await e2e.http('PATCH', `/users/${user.id}/recover`, {
        token: admin.token,
      });
      const unknown = await e2e.http('DELETE', '/users/999999', {
        token: admin.token,
      });
      expect(notDeleted.status).toBe(400);
      expect(unknown.status).toBe(404);
    });
  });
});
