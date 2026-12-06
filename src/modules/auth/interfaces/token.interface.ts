/** Claims inside an access token. */
export interface JwtPayload {
  /** User id. */
  sub: string;
  /** Session id; the token dies as soon as that session is revoked. */
  sid: string;
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  /** Opaque `<sessionId>.<secret>`; single use, rotated on every refresh. */
  refreshToken: string;
  /** Access token expiry as a Unix timestamp (seconds). */
  sessionExpiry: number;
}
