/** All durations are in seconds. */

export const SESSION = {
  accessTokenTtl: 15 * 60,
  /** Sliding: every refresh extends the session by this much. */
  refreshTokenTtl: 7 * 24 * 60 * 60,
  maxPerUser: 5,
} as const;

export const OTP = {
  ttl: 2 * 60,
  /** Wrong guesses allowed per issued code before it is burned. */
  maxVerifyAttempts: 5,
  /** Codes that can be sent to one mobile per window. */
  sendLimit: 3,
  sendWindow: 10 * 60,
} as const;

export const LOGIN_LOCK = {
  maxFailures: 5,
  window: 15 * 60,
} as const;

/** How long signup details wait for OTP confirmation. */
export const PENDING_SIGNUP_TTL = 10 * 60;
