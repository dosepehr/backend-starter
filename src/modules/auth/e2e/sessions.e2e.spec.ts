import { SESSION } from '@/modules/auth/auth.constants';
import { createE2eApp, E2eApp } from '@/test/e2e-app';
import {
  login,
  seedUser,
  sessionIdOf,
  TEST_PASSWORD,
  TokenPair,
  uniqueIdentity,
} from '@/test/e2e-users';

jest.setTimeout(60_000);

interface SessionView {
  id: string;
  current: boolean;
  ip: string;
  userAgent: string;
}

describe('sessions and limits (e2e)', () => {
  let e2e: E2eApp;
  beforeAll(async () => (e2e = await createE2eApp()));
  afterAll(() => e2e?.close());

  const me = (token: string) => e2e.http('GET', '/auth/me', { token });
  const refresh = (refreshToken: string) =>
    e2e.http<TokenPair>('POST', '/auth/refresh', { body: { refreshToken } });

  describe('authentication errors', () => {
    it('no token → TOKEN_MISSING, garbage token → TOKEN_INVALID', async () => {
      expect((await e2e.http('GET', '/auth/me')).body.code).toBe(
        'TOKEN_MISSING',
      );
      expect((await me('not.a.jwt')).body.code).toBe('TOKEN_INVALID');
    });
  });

  describe('session list and revoke', () => {
    it('lists sessions by id with the caller marked current, never the refresh secret', async () => {
      const user = await seedUser(e2e.dataSource);
      const first = await login(e2e.http, user.mobile);
      const second = await login(e2e.http, user.mobile);

      const res = await e2e.http<SessionView[]>('GET', '/auth/sessions', {
        token: second.accessToken,
      });
      const list = res.body.data!;
      expect(list).toHaveLength(2);
      expect(list[0]).toMatchObject({ id: sessionIdOf(second), current: true });
      expect(list[1]).toMatchObject({ id: sessionIdOf(first), current: false });
      expect(JSON.stringify(res.body)).not.toContain(
        first.refreshToken.split('.')[1],
      );
    });

    it('revoking a session kills its access token immediately', async () => {
      const user = await seedUser(e2e.dataSource);
      const a = await login(e2e.http, user.mobile);
      const b = await login(e2e.http, user.mobile);

      const res = await e2e.http('DELETE', `/auth/sessions/${sessionIdOf(a)}`, {
        token: b.accessToken,
      });
      expect(res.status).toBe(200);
      expect((await me(a.accessToken)).body.code).toBe('SESSION_REVOKED');
      expect((await me(b.accessToken)).status).toBe(200);
    });

    it("cannot revoke another user's session; bad ids → 400/404", async () => {
      const [owner, stranger] = [
        await seedUser(e2e.dataSource),
        await seedUser(e2e.dataSource),
      ];
      const ownerTokens = await login(e2e.http, owner.mobile);
      const strangerToken = (await login(e2e.http, stranger.mobile))
        .accessToken;

      const foreign = await e2e.http(
        'DELETE',
        `/auth/sessions/${sessionIdOf(ownerTokens)}`,
        {
          token: strangerToken,
        },
      );
      const notUuid = await e2e.http('DELETE', '/auth/sessions/abc', {
        token: strangerToken,
      });
      expect(foreign.body.code).toBe('SESSION_NOT_FOUND');
      expect(notUuid.status).toBe(400);
      expect((await me(ownerTokens.accessToken)).status).toBe(200);
    });

    it(`keeps at most ${SESSION.maxPerUser} sessions, evicting the least recently used`, async () => {
      const user = await seedUser(e2e.dataSource);
      const sessions: TokenPair[] = [];
      for (let i = 0; i <= SESSION.maxPerUser; i++) {
        sessions.push(await login(e2e.http, user.mobile));
      }
      expect((await me(sessions[0].accessToken)).body.code).toBe(
        'SESSION_REVOKED',
      );
      const list = await e2e.http<SessionView[]>('GET', '/auth/sessions', {
        token: sessions[SESSION.maxPerUser].accessToken,
      });
      expect(list.body.data).toHaveLength(SESSION.maxPerUser);
    });

    it('logout ends the session immediately', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      expect(
        (await e2e.http('POST', '/auth/logout', { token: accessToken })).status,
      ).toBe(200);
      expect((await me(accessToken)).body.code).toBe('SESSION_REVOKED');
    });
  });

  describe('refresh rotation', () => {
    it('rotates the secret on the same session', async () => {
      const user = await seedUser(e2e.dataSource);
      const first = await login(e2e.http, user.mobile);
      const next = (await refresh(first.refreshToken)).body.data!;

      expect(next.refreshToken).not.toBe(first.refreshToken);
      expect(sessionIdOf(next)).toBe(sessionIdOf(first));
      expect((await me(next.accessToken)).status).toBe(200);
    });

    it('replaying a rotated token revokes every session of the user', async () => {
      const user = await seedUser(e2e.dataSource);
      const stolen = await login(e2e.http, user.mobile);
      const other = await login(e2e.http, user.mobile);
      await refresh(stolen.refreshToken);

      expect((await refresh(stolen.refreshToken)).body.code).toBe(
        'REFRESH_TOKEN_INVALID',
      );
      expect((await me(other.accessToken)).body.code).toBe('SESSION_REVOKED');
    });

    it('of two concurrent refreshes with one token, exactly one succeeds', async () => {
      const user = await seedUser(e2e.dataSource);
      const { refreshToken } = await login(e2e.http, user.mobile);

      const results = await Promise.all([
        refresh(refreshToken),
        refresh(refreshToken),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('malformed or unknown refresh tokens → 401 REFRESH_TOKEN_INVALID', async () => {
      for (const token of ['nope', `${crypto.randomUUID()}.secret`]) {
        expect((await refresh(token)).body.code).toBe('REFRESH_TOKEN_INVALID');
      }
    });
  });

  describe('OTP limits', () => {
    it('5 wrong guesses burn the code; the 6th attempt → 429', async () => {
      const { mobile, name } = uniqueIdentity();
      const details = await e2e.http<{ otp: string }>(
        'POST',
        '/auth/signup/details',
        {
          body: { mobile, name, password: TEST_PASSWORD },
        },
      );
      const otp = details.body.data!.otp;
      const wrong = otp === '000000' ? '111111' : '000000';

      for (let i = 0; i < 5; i++) {
        const res = await e2e.http('POST', '/auth/signup/verify', {
          body: { mobile, otp: wrong },
        });
        expect(res.body.code).toBe('OTP_INVALID');
      }
      const burned = await e2e.http('POST', '/auth/signup/verify', {
        body: { mobile, otp },
      });
      expect(burned).toMatchObject({
        status: 429,
        body: { code: 'OTP_TOO_MANY_ATTEMPTS' },
      });
      const after = await e2e.http('POST', '/auth/signup/verify', {
        body: { mobile, otp },
      });
      expect(after.body.code).toBe('OTP_INVALID');
    });

    it('at most 3 codes per mobile per window → 429 OTP_RATE_LIMITED', async () => {
      const user = await seedUser(e2e.dataSource);
      const send = () =>
        e2e.http('POST', '/auth/otp/resend', {
          body: { mobile: user.mobile, type: 'login' },
        });
      for (let i = 0; i < 3; i++) expect((await send()).status).toBe(200);
      expect((await send()).body.code).toBe('OTP_RATE_LIMITED');
    });

    it('of two concurrent submissions of one correct code, exactly one logs in', async () => {
      const user = await seedUser(e2e.dataSource);
      const sent = await e2e.http<{ otp: string }>('POST', '/auth/otp/resend', {
        body: { mobile: user.mobile, type: 'login' },
      });
      const verify = () =>
        e2e.http('POST', '/auth/login/otp/verify', {
          body: { mobile: user.mobile, otp: sent.body.data!.otp },
        });

      const results = await Promise.all([verify(), verify()]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });
  });

  describe('login lockout', () => {
    it('5 failures lock the mobile (429 ACCOUNT_LOCKED), even with the right password', async () => {
      const user = await seedUser(e2e.dataSource);
      for (let i = 0; i < 5; i++) {
        const res = await e2e.http('POST', '/auth/login', {
          body: { mobile: user.mobile, password: 'Wrong-Pass-1!' },
        });
        expect(res.body.code).toBe('INVALID_CREDENTIALS');
      }
      const locked = await e2e.http('POST', '/auth/login', {
        body: { mobile: user.mobile, password: TEST_PASSWORD },
      });
      expect(locked).toMatchObject({
        status: 429,
        body: { code: 'ACCOUNT_LOCKED' },
      });
    });

    it('a successful login resets the failure count', async () => {
      const user = await seedUser(e2e.dataSource);
      const fail = () =>
        e2e.http('POST', '/auth/login', {
          body: { mobile: user.mobile, password: 'Wrong-Pass-1!' },
        });
      for (let i = 0; i < 4; i++) await fail();
      await login(e2e.http, user.mobile);
      for (let i = 0; i < 4; i++) await fail();
      await expect(login(e2e.http, user.mobile)).resolves.toBeTruthy();
    });
  });
});
