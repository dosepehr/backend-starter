import { DataSource } from 'typeorm';
import { hashPassword } from '@/common/utils/hash';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { HttpClient } from './http-client';

export const TEST_PASSWORD = 'Test-Pass-123!';
export const OTHER_PASSWORD = 'Test-Pass-456!';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  sessionExpiry: number;
}

let sequence = 0;

/** A unique valid mobile (09…) and username for this test run. */
export function uniqueIdentity() {
  sequence += 1;
  const suffix = String(Date.now() % 1e6).padStart(6, '0');
  return {
    mobile: `09${String(sequence).padStart(3, '0')}${suffix}`,
    name: `user_${sequence}_${suffix}`,
  };
}

/** Inserts a user straight into the database (no audit actor). */
export async function seedUser(
  dataSource: DataSource,
  { role = UserRole.USER, password = TEST_PASSWORD } = {},
): Promise<User & { plainPassword: string }> {
  const users = dataSource.getRepository(User);
  const user = await users.save(
    users.create({
      ...uniqueIdentity(),
      role,
      password: await hashPassword(password),
    }),
  );
  return Object.assign(user, { plainPassword: password });
}

export async function login(
  http: HttpClient,
  mobile: string,
  password = TEST_PASSWORD,
): Promise<TokenPair> {
  const res = await http<TokenPair>('POST', '/auth/login', {
    body: { mobile, password },
  });
  if (res.status !== 200) {
    throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data as TokenPair;
}

/** The session id half of a refresh token (`<sessionId>.<secret>`). */
export const sessionIdOf = (tokens: TokenPair) =>
  tokens.refreshToken.split('.')[0];
