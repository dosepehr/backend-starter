import { mkdir, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { UPLOADS_ROOT } from '@/modules/file/file-storage';
import { createE2eApp, E2eApp } from '@/test/e2e-app';
import { seedUser, TEST_PASSWORD } from '@/test/e2e-users';

jest.setTimeout(60_000);

describe('HTTP layer (e2e)', () => {
  let e2e: E2eApp;
  beforeAll(async () => (e2e = await createE2eApp()));
  afterAll(() => e2e?.close());

  describe('health', () => {
    it('is public and reports every dependency', async () => {
      const res = await e2e.http<{
        status: string;
        info: Record<string, unknown>;
      }>('GET', '/health');
      expect(res.status).toBe(200);
      expect(res.body.data!.status).toBe('ok');
      expect(Object.keys(res.body.data!.info).sort()).toEqual([
        'database',
        'disk',
        'memory_heap',
        'redis',
      ]);
    });

    it('is exempt from rate limiting', async () => {
      const statuses = await Promise.all(
        Array.from({ length: 15 }, () =>
          e2e.http('GET', '/health', { ip: '10.99.0.1' }).then((r) => r.status),
        ),
      );
      expect(new Set(statuses)).toEqual(new Set([200]));
    });
  });

  describe('envelopes', () => {
    it('wraps success with the message from @DocsResponse', async () => {
      const user = await seedUser(e2e.dataSource);
      const res = await e2e.http('POST', '/auth/login', {
        body: { mobile: user.mobile, password: TEST_PASSWORD },
      });
      expect(res.body).toMatchObject({
        status: true,
        message: 'Logged in successfully',
      });
    });

    it('wraps errors with status, code, message and requestId', async () => {
      const res = await e2e.http('GET', '/auth/me');
      expect(res.body).toEqual({
        status: false,
        code: 'TOKEN_MISSING',
        message: 'No token provided',
        requestId: res.headers.get('x-request-id'),
      });
    });

    it('unknown routes → 404 NOT_FOUND in the same envelope', async () => {
      const res = await e2e.http('GET', '/nope');
      expect(res).toMatchObject({
        status: 404,
        body: { status: false, code: 'NOT_FOUND' },
      });
    });

    it('strips unknown body fields instead of rejecting them', async () => {
      const user = await seedUser(e2e.dataSource);
      const res = await e2e.http('POST', '/auth/check-mobile', {
        body: { mobile: user.mobile, role: 'ADMIN', extra: true },
      });
      expect(res.status).toBe(200);
    });
  });

  describe('request id', () => {
    it('echoes a safe client X-Request-ID', async () => {
      const res = await e2e.http('GET', '/auth/me', {
        headers: { 'x-request-id': 'abc-123' },
      });
      expect(res.headers.get('x-request-id')).toBe('abc-123');
      expect(res.body.requestId).toBe('abc-123');
    });

    it('replaces an unsafe one with a generated UUID', async () => {
      const res = await e2e.http('GET', '/auth/me', {
        headers: { 'x-request-id': 'bad id <script>' },
      });
      expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  describe('rate limiting', () => {
    it('limits one IP to 10 requests per second', async () => {
      const results = await Promise.all(
        Array.from({ length: 15 }, () =>
          e2e.http('GET', '/auth/me', { ip: '10.98.0.1' }),
        ),
      );
      const limited = results.filter((r) => r.status === 429);
      expect(limited.length).toBeGreaterThan(0);
      expect(limited[0].body.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('security headers and CORS', () => {
    it('sets helmet headers', async () => {
      const res = await e2e.http('GET', '/health');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-security-policy')).toContain(
        "default-src 'self'",
      );
    });

    it('allows the configured origin only', async () => {
      const allowed = await e2e.http('GET', '/health', {
        headers: { origin: 'http://allowed.test' },
      });
      const other = await e2e.http('GET', '/health', {
        headers: { origin: 'http://evil.test' },
      });
      expect(allowed.headers.get('access-control-allow-origin')).toBe(
        'http://allowed.test',
      );
      expect(other.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('does not serve Swagger when SWAGGER_ENABLED=false', async () => {
      expect((await fetch(`${e2e.origin}/docs`)).status).toBe(404);
    });
  });

  describe('static uploads', () => {
    const folder = join(UPLOADS_ROOT, 'e2e-static');
    beforeAll(async () => {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, 'page.html'), '<script>alert(1)</script>');
      await writeFile(join(folder, '.secret'), 'hidden');
    });
    afterAll(() => rm(folder, { recursive: true, force: true }));

    it('serves files sandboxed, so uploaded HTML cannot run scripts', async () => {
      const res = await fetch(`${e2e.origin}/uploads/e2e-static/page.html`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-security-policy')).toBe(
        "default-src 'none'; sandbox",
      );
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    });

    it('denies dotfiles and directory listings', async () => {
      expect(
        (await fetch(`${e2e.origin}/uploads/e2e-static/.secret`)).status,
      ).not.toBe(200);
      expect(
        (await fetch(`${e2e.origin}/uploads/e2e-static/`)).status,
      ).not.toBe(200);
    });
  });
});
