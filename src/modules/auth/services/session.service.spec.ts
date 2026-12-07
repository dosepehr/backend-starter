import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UsersService } from '@/modules/users/users.service';
import { createTestCache, destroyTestCache } from '@/test/redis-cache';
import { SESSION } from '../auth.constants';
import { SessionService } from './session.service';

const client = { ip: '127.0.0.1', userAgent: 'jest' };

describe('SessionService (Redis)', () => {
  let cache: CacheService;
  let sessions: SessionService;
  const users = new Map<number, { id: number; role: UserRole }>();
  let nextUserId = 1;

  const newUser = (role = UserRole.USER) => {
    const user = { id: nextUserId++ + process.pid * 1000, role };
    users.set(user.id, user);
    return user;
  };

  beforeAll(async () => {
    cache = await createTestCache();
    const jwt = new JwtService({
      secret: 'test-secret-test-secret-test-secret',
      signOptions: { expiresIn: SESSION.accessTokenTtl },
    });
    const usersService = {
      findById: (id: number) => Promise.resolve(users.get(id) ?? null),
    } as unknown as UsersService;
    sessions = new SessionService(jwt, cache, usersService);
  });

  afterAll(() => destroyTestCache(cache));

  it('authenticates an access token while its session lives', async () => {
    const user = newUser(UserRole.ADMIN);
    const { accessToken } = await sessions.create(user.id, client);

    const caller = await sessions.authenticate(accessToken);
    expect(caller).toMatchObject({ id: user.id, role: UserRole.ADMIN });
  });

  it('reads the role from the user record, not the token', async () => {
    const user = newUser(UserRole.ADMIN);
    const { accessToken } = await sessions.create(user.id, client);

    user.role = UserRole.USER;
    await expect(sessions.authenticate(accessToken)).resolves.toMatchObject({
      role: UserRole.USER,
    });
  });

  it('rejects the access token as soon as its session is revoked', async () => {
    const user = newUser();
    const { accessToken } = await sessions.create(user.id, client);
    const { sessionId } = await sessions.authenticate(accessToken);

    await expect(sessions.revoke(user.id, sessionId)).resolves.toBe(true);
    await expect(sessions.authenticate(accessToken)).rejects.toMatchObject({
      errorCode: 'SESSION_REVOKED',
    });
  });

  it('never stores or lists the refresh secret', async () => {
    const user = newUser();
    const { refreshToken, accessToken } = await sessions.create(
      user.id,
      client,
    );
    const { sessionId } = await sessions.authenticate(accessToken);
    const [, secret] = refreshToken.split('.');

    const stored = JSON.stringify(await cache.get(`session:${sessionId}`));
    expect(stored).not.toContain(secret);

    const listed = await sessions.list(user.id, sessionId);
    expect(JSON.stringify(listed)).not.toContain(secret);
    expect(listed).toEqual([
      expect.objectContaining({ id: sessionId, current: true, ip: client.ip }),
    ]);
  });

  it('rotates the refresh token and keeps the same session', async () => {
    const user = newUser();
    const first = await sessions.create(user.id, client);
    const second = await sessions.refresh(first.refreshToken, client);

    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.refreshToken.split('.')[0]).toBe(
      first.refreshToken.split('.')[0],
    );
    await expect(
      sessions.authenticate(second.accessToken),
    ).resolves.toBeDefined();
  });

  it('revokes every session when a rotated refresh token is replayed', async () => {
    const user = newUser();
    const stolen = await sessions.create(user.id, client);
    const other = await sessions.create(user.id, client);
    await sessions.refresh(stolen.refreshToken, client);

    await expect(sessions.refresh(stolen.refreshToken, client)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(sessions.authenticate(other.accessToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects malformed refresh tokens', async () => {
    await expect(sessions.refresh('garbage', client)).rejects.toMatchObject({
      errorCode: 'REFRESH_TOKEN_INVALID',
    });
  });

  it('caps sessions per user, evicting the least recently used', async () => {
    const user = newUser();
    const created = [];
    for (let i = 0; i <= SESSION.maxPerUser; i++) {
      created.push(await sessions.create(user.id, client));
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    await expect(sessions.authenticate(created[0].accessToken)).rejects.toThrow(
      UnauthorizedException,
    );
    const live = await sessions.list(user.id, 'none');
    expect(live).toHaveLength(SESSION.maxPerUser);
  });

  it('revokeAll can keep the current session', async () => {
    const user = newUser();
    const keep = await sessions.create(user.id, client);
    const drop = await sessions.create(user.id, client);
    const { sessionId } = await sessions.authenticate(keep.accessToken);

    await sessions.revokeAll(user.id, { except: sessionId });

    await expect(
      sessions.authenticate(keep.accessToken),
    ).resolves.toBeDefined();
    await expect(sessions.authenticate(drop.accessToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('a deleted user can neither refresh nor use an access token', async () => {
    const user = newUser();
    const { accessToken, refreshToken } = await sessions.create(
      user.id,
      client,
    );
    users.delete(user.id);

    await expect(sessions.authenticate(accessToken)).rejects.toMatchObject({
      errorCode: 'SESSION_REVOKED',
    });
    await expect(sessions.refresh(refreshToken, client)).rejects.toMatchObject({
      errorCode: 'REFRESH_TOKEN_INVALID',
    });
  });

  it("revoke() refuses another user's session", async () => {
    const owner = newUser();
    const stranger = newUser();
    const { accessToken } = await sessions.create(owner.id, client);
    const { sessionId } = await sessions.authenticate(accessToken);

    await expect(sessions.revoke(stranger.id, sessionId)).resolves.toBe(false);
    await expect(sessions.authenticate(accessToken)).resolves.toBeDefined();
  });

  it('drops sessions that expired in Redis from the list and the index', async () => {
    const user = newUser();
    const kept = await sessions.create(user.id, client);
    const expired = await sessions.create(user.id, client);
    const { sessionId: expiredId } = await sessions.authenticate(
      expired.accessToken,
    );
    // Simulates the session key reaching its TTL before the index does.
    await cache.del(`session:${expiredId}`);

    const { sessionId: keptId } = await sessions.authenticate(kept.accessToken);
    const list = await sessions.list(user.id, keptId);
    expect(list.map((s) => s.id)).toEqual([keptId]);
    await expect(
      cache.zScore(`user-sessions:${user.id}`, expiredId),
    ).resolves.toBeNull();
  });
});
