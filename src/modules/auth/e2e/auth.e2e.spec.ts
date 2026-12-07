import { createE2eApp, E2eApp } from '@/test/e2e-app';
import {
  login,
  OTHER_PASSWORD,
  seedUser,
  TEST_PASSWORD,
  TokenPair,
  uniqueIdentity,
} from '@/test/e2e-users';

jest.setTimeout(60_000);

interface Profile {
  id: number;
  name: string;
  mobile: string;
  email: string | null;
  role: string;
  createdBy: unknown;
}

describe('auth (e2e)', () => {
  let e2e: E2eApp;
  beforeAll(async () => (e2e = await createE2eApp()));
  afterAll(() => e2e?.close());

  const me = (token: string) => e2e.http<Profile>('GET', '/auth/me', { token });

  describe('signup', () => {
    const { mobile, name } = uniqueIdentity();
    let otp: string;

    it('check-mobile tells a new number to sign up, without sending an OTP', async () => {
      const res = await e2e.http('POST', '/auth/check-mobile', {
        body: { mobile },
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ action: 'signup' });
    });

    it('resending a signup OTP before the details step → 404 SIGNUP_EXPIRED', async () => {
      const res = await e2e.http('POST', '/auth/otp/resend', {
        body: { mobile, type: 'signup' },
      });
      expect(res).toMatchObject({
        status: 404,
        body: { code: 'SIGNUP_EXPIRED' },
      });
    });

    it('signup/details returns the OTP outside production', async () => {
      const res = await e2e.http<{ otp: string }>(
        'POST',
        '/auth/signup/details',
        { body: { mobile, name, password: TEST_PASSWORD } },
      );
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Signup details saved, OTP sent');
      otp = res.body.data!.otp;
      expect(otp).toMatch(/^\d{6}$/);
    });

    it('a wrong OTP → 401 OTP_INVALID', async () => {
      const res = await e2e.http('POST', '/auth/signup/verify', {
        body: { mobile, otp: otp === '000000' ? '111111' : '000000' },
      });
      expect(res).toMatchObject({ status: 401, body: { code: 'OTP_INVALID' } });
    });

    it('signup/verify creates the account and logs in', async () => {
      const res = await e2e.http<TokenPair>('POST', '/auth/signup/verify', {
        body: { mobile, otp },
      });
      expect(res.status).toBe(201);
      expect(res.body.data!.refreshToken).toMatch(/^[0-9a-f-]{36}\.[\w-]{43}$/);

      const profile = (await me(res.body.data!.accessToken)).body.data!;
      expect(profile).toMatchObject({ mobile, name, role: 'USER' });
      expect(profile).not.toHaveProperty('password');
      // Self-signup has no acting user.
      expect(profile.createdBy).toBeNull();
    });

    it('the same OTP cannot be used twice', async () => {
      const res = await e2e.http('POST', '/auth/signup/verify', {
        body: { mobile, otp },
      });
      expect(res.body.code).toBe('OTP_INVALID');
    });

    it('a taken mobile or username → 409', async () => {
      const mobileTaken = await e2e.http('POST', '/auth/signup/details', {
        body: { mobile, name: uniqueIdentity().name, password: TEST_PASSWORD },
      });
      const nameTaken = await e2e.http('POST', '/auth/signup/details', {
        body: {
          mobile: uniqueIdentity().mobile,
          name,
          password: TEST_PASSWORD,
        },
      });
      expect(mobileTaken.body.code).toBe('MOBILE_TAKEN');
      expect(nameTaken.body.code).toBe('USERNAME_TAKEN');
    });

    it('weak input → 400 with errors grouped by field', async () => {
      const res = await e2e.http('POST', '/auth/signup/details', {
        body: { mobile: '123', name: 'x', password: 'weak' },
      });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors!).sort()).toEqual([
        'mobile',
        'name',
        'password',
      ]);
    });
  });

  describe('login', () => {
    it('password login returns a token pair; wrong or unknown → same 401', async () => {
      const user = await seedUser(e2e.dataSource);
      expect((await login(e2e.http, user.mobile)).accessToken).toBeTruthy();

      for (const mobile of [user.mobile, uniqueIdentity().mobile]) {
        const res = await e2e.http('POST', '/auth/login', {
          body: { mobile, password: 'Wrong-Pass-1!' },
        });
        expect(res.body.code).toBe('INVALID_CREDENTIALS');
      }
    });

    it('check-mobile on a registered number sends a login OTP that logs in', async () => {
      const user = await seedUser(e2e.dataSource);
      const check = await e2e.http<{ action: string; otp: string }>(
        'POST',
        '/auth/check-mobile',
        { body: { mobile: user.mobile } },
      );
      expect(check.body.data!.action).toBe('login');

      const res = await e2e.http('POST', '/auth/login/otp/verify', {
        body: { mobile: user.mobile, otp: check.body.data!.otp },
      });
      expect(res.status).toBe(200);
    });

    it('otp/resend for login: unknown mobile → 404, known → new OTP', async () => {
      const user = await seedUser(e2e.dataSource);
      const unknown = await e2e.http('POST', '/auth/otp/resend', {
        body: { mobile: uniqueIdentity().mobile, type: 'login' },
      });
      const known = await e2e.http<{ otp: string }>(
        'POST',
        '/auth/otp/resend',
        {
          body: { mobile: user.mobile, type: 'login' },
        },
      );
      expect(unknown.body.code).toBe('USER_NOT_FOUND');
      expect(known.body.data!.otp).toMatch(/^\d{6}$/);
    });
  });

  describe('profile', () => {
    it('updates name and email; email null clears it', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      const name = uniqueIdentity().name;

      const updated = await e2e.http<Profile>('PATCH', '/auth/me', {
        token: accessToken,
        body: { name, email: 'someone@example.com' },
      });
      expect(updated.body.data).toMatchObject({
        name,
        email: 'someone@example.com',
      });

      const cleared = await e2e.http<Profile>('PATCH', '/auth/me', {
        token: accessToken,
        body: { email: null },
      });
      expect(cleared.body.data!.email).toBeNull();
    });

    it('a taken email → 409 EMAIL_TAKEN', async () => {
      const [a, b] = [
        await seedUser(e2e.dataSource),
        await seedUser(e2e.dataSource),
      ];
      const tokenA = (await login(e2e.http, a.mobile)).accessToken;
      const tokenB = (await login(e2e.http, b.mobile)).accessToken;
      await e2e.http('PATCH', '/auth/me', {
        token: tokenA,
        body: { email: 'x@example.com' },
      });

      const res = await e2e.http('PATCH', '/auth/me', {
        token: tokenB,
        body: { email: 'x@example.com' },
      });
      expect(res.body.code).toBe('EMAIL_TAKEN');
    });

    it('a wrong oldPassword → 400 WRONG_PASSWORD (not 401), session kept', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      const res = await e2e.http('PATCH', '/auth/me', {
        token: accessToken,
        body: {
          oldPassword: 'Wrong-Pass-1!',
          newPassword: OTHER_PASSWORD,
          rePassword: OTHER_PASSWORD,
        },
      });
      expect(res).toMatchObject({
        status: 400,
        body: { code: 'WRONG_PASSWORD' },
      });
      expect(res.body.errors).toHaveProperty('oldPassword');
      expect((await me(accessToken)).status).toBe(200);
    });

    it('newPassword without a matching rePassword or oldPassword → 400', async () => {
      const user = await seedUser(e2e.dataSource);
      const { accessToken } = await login(e2e.http, user.mobile);
      const res = await e2e.http('PATCH', '/auth/me', {
        token: accessToken,
        body: { newPassword: OTHER_PASSWORD, rePassword: 'Other-Pass-9!' },
      });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors!)).toEqual(
        expect.arrayContaining(['oldPassword', 'rePassword']),
      );
    });

    it('changing the password keeps this session and ends every other one', async () => {
      const user = await seedUser(e2e.dataSource);
      const current = await login(e2e.http, user.mobile);
      const other = await login(e2e.http, user.mobile);

      const res = await e2e.http('PATCH', '/auth/me', {
        token: current.accessToken,
        body: {
          oldPassword: TEST_PASSWORD,
          newPassword: OTHER_PASSWORD,
          rePassword: OTHER_PASSWORD,
        },
      });
      expect(res.status).toBe(200);
      expect((await me(current.accessToken)).status).toBe(200);
      expect((await me(other.accessToken)).body.code).toBe('SESSION_REVOKED');
      await expect(
        login(e2e.http, user.mobile, OTHER_PASSWORD),
      ).resolves.toBeTruthy();
    });
  });

  describe('forgot / reset password', () => {
    it('resets the password, ends all sessions and starts a new one', async () => {
      const user = await seedUser(e2e.dataSource);
      const old = await login(e2e.http, user.mobile);

      const forgot = await e2e.http<{ otp: string }>(
        'POST',
        '/auth/password/forgot',
        {
          body: { mobile: user.mobile },
        },
      );
      const reset = await e2e.http<TokenPair>('POST', '/auth/password/reset', {
        body: {
          mobile: user.mobile,
          otp: forgot.body.data!.otp,
          newPassword: OTHER_PASSWORD,
        },
      });

      expect(reset.status).toBe(200);
      expect((await me(old.accessToken)).body.code).toBe('SESSION_REVOKED');
      expect((await me(reset.body.data!.accessToken)).status).toBe(200);
      await expect(
        login(e2e.http, user.mobile, OTHER_PASSWORD),
      ).resolves.toBeTruthy();
    });

    it('forgot for an unknown mobile → 404 USER_NOT_FOUND', async () => {
      const res = await e2e.http('POST', '/auth/password/forgot', {
        body: { mobile: uniqueIdentity().mobile },
      });
      expect(res.body.code).toBe('USER_NOT_FOUND');
    });
  });
});
