import * as bcrypt from 'bcrypt';
import { createHash, timingSafeEqual } from 'crypto';

const BCRYPT_ROUNDS = 12;

export const hashPassword = (plain: string): Promise<string> =>
  bcrypt.hash(plain, BCRYPT_ROUNDS);

export const verifyPassword = (plain: string, hash: string): Promise<boolean> =>
  bcrypt.compare(plain, hash);

/** Fast one-way hash for high-entropy secrets (refresh tokens), not passwords. */
export const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

/** Constant-time string comparison, so response timing reveals nothing. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Compared against when no user matches, so a login for an unknown mobile
// takes as long as one with a wrong password (no account enumeration by timing).
const DUMMY_PASSWORD_HASH =
  '$2b$12$Tvcd6E.VvJ470JfH0WbdVOig67j.xXHmLrFH5VIzoi4u32/7YofOi';

/** Like verifyPassword, but spends the same time when there is no hash to check. */
export const verifyPasswordConstantTime = async (
  plain: string,
  hash: string | undefined,
): Promise<boolean> => {
  const matches = await verifyPassword(plain, hash ?? DUMMY_PASSWORD_HASH);
  return matches && hash !== undefined;
};
