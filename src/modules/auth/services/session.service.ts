import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'crypto';
import { ClientInfo } from '@/common/decorators/client-info.decorator';
import { ErrorCode } from '@/common/exceptions/error-code.enum';
import { safeEqual, sha256 } from '@/common/utils/hash';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { UsersService } from '@/modules/users/users.service';
import { SESSION } from '../auth.constants';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { JwtPayload, TokenPair } from '../interfaces/token.interface';

interface StoredSession extends ClientInfo {
  userId: number;
  /** sha256 of the current refresh secret; rotated on every refresh. */
  secretHash: string;
  createdAt: number;
  lastUsedAt: number;
}

export interface SessionView extends ClientInfo {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  /** True for the session making the request. */
  current: boolean;
}

// session:<id> holds the session; user-sessions:<userId> is a sorted set of
// that user's session ids scored by last use (for listing and the cap).
const sessionKey = (sessionId: string) => `session:${sessionId}`;
const userSessionsKey = (userId: number) => `user-sessions:${userId}`;

const unauthorized = (message: string, errorCode: ErrorCode) =>
  new UnauthorizedException(message, { errorCode });

/**
 * Server-side sessions behind JWT access tokens. An access token is only
 * accepted while its session exists, so logout and revoke take effect
 * immediately — no token blacklist needed.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly cache: CacheService,
    private readonly usersService: UsersService,
  ) {}

  /** Starts a session (login, signup, password reset) and returns its first tokens. */
  async create(userId: number, client: ClientInfo): Promise<TokenPair> {
    const sessionId = randomUUID();
    const secret = newSecret();
    const now = Date.now();

    await this.save(sessionId, {
      userId,
      secretHash: sha256(secret),
      ...client,
      createdAt: now,
      lastUsedAt: now,
    });
    await this.enforceSessionCap(userId);

    return this.issueTokens(userId, sessionId, secret);
  }

  /**
   * Rotates the refresh token. Presenting an already-rotated token means it
   * was copied, so every session of that user is revoked.
   */
  async refresh(refreshToken: string, client: ClientInfo): Promise<TokenPair> {
    const invalid = unauthorized(
      'Invalid or expired refresh token',
      ErrorCode.REFRESH_TOKEN_INVALID,
    );

    const [sessionId, secret] = refreshToken.split('.');
    if (!sessionId || !secret) throw invalid;

    const session = await this.cache.get<StoredSession>(sessionKey(sessionId));
    if (!session) throw invalid;

    if (!safeEqual(sha256(secret), session.secretHash)) {
      await this.revokeAll(session.userId);
      throw invalid;
    }

    if (!(await this.usersService.findById(session.userId))) {
      await this.revoke(session.userId, sessionId);
      throw invalid;
    }

    const nextSecret = newSecret();
    const next: StoredSession = {
      ...session,
      ...client,
      secretHash: sha256(nextSecret),
      lastUsedAt: Date.now(),
    };
    // Compare-and-swap: of two concurrent refreshes with the same token only
    // one rotates; the other is a replay and is handled like one.
    const rotated = await this.cache.replaceIf(
      sessionKey(sessionId),
      'secretHash',
      session.secretHash,
      next,
      SESSION.refreshTokenTtl,
    );
    if (!rotated) {
      await this.revokeAll(session.userId);
      throw invalid;
    }
    await this.index(sessionId, next);

    return this.issueTokens(session.userId, sessionId, nextSecret);
  }

  /** Verifies an access token and resolves the caller. Throws 401 otherwise. */
  async authenticate(accessToken: string): Promise<AuthenticatedUser> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(accessToken);
    } catch {
      throw unauthorized('Invalid or expired token', ErrorCode.TOKEN_INVALID);
    }

    const userId = Number(payload.sub);
    const session = await this.cache.get<StoredSession>(
      sessionKey(payload.sid),
    );
    if (session?.userId !== userId) {
      throw unauthorized('Session has been revoked', ErrorCode.SESSION_REVOKED);
    }

    // Role comes from the DB, so role changes apply on the next request.
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw unauthorized('Session has been revoked', ErrorCode.SESSION_REVOKED);
    }

    return { id: user.id, role: user.role, sessionId: payload.sid };
  }

  /** The user's live sessions, most recently used first. */
  async list(userId: number, currentSessionId: string): Promise<SessionView[]> {
    const sessions = await this.liveSessions(userId);

    return sessions.reverse().map(({ id, session }) => ({
      id,
      ip: session.ip,
      userAgent: session.userAgent,
      createdAt: new Date(session.createdAt).toISOString(),
      lastUsedAt: new Date(session.lastUsedAt).toISOString(),
      current: id === currentSessionId,
    }));
  }

  /** Ends one session. Returns false if it is not a live session of this user. */
  async revoke(userId: number, sessionId: string): Promise<boolean> {
    const session = await this.cache.get<StoredSession>(sessionKey(sessionId));
    await this.cache.zRem(userSessionsKey(userId), sessionId);
    if (session?.userId !== userId) return false;

    await this.cache.del(sessionKey(sessionId));
    return true;
  }

  /** Ends every session of the user, optionally keeping one (the caller's). */
  async revokeAll(
    userId: number,
    options: { except?: string } = {},
  ): Promise<void> {
    const ids = await this.cache.zRange(userSessionsKey(userId));
    const doomed = ids.filter((id) => id !== options.except);

    await this.cache.del(...doomed.map(sessionKey));
    await this.cache.zRem(userSessionsKey(userId), ...doomed);
  }

  private async save(sessionId: string, session: StoredSession): Promise<void> {
    await this.cache.set(
      sessionKey(sessionId),
      session,
      SESSION.refreshTokenTtl,
    );
    await this.index(sessionId, session);
  }

  /** Records the session in the user's index, scored by last use. */
  private async index(
    sessionId: string,
    session: StoredSession,
  ): Promise<void> {
    const indexKey = userSessionsKey(session.userId);
    await this.cache.zAdd(indexKey, session.lastUsedAt, sessionId);
    await this.cache.expire(indexKey, SESSION.refreshTokenTtl);
  }

  /** Live sessions, least recently used first. Drops expired ids from the index. */
  private async liveSessions(
    userId: number,
  ): Promise<{ id: string; session: StoredSession }[]> {
    const ids = await this.cache.zRange(userSessionsKey(userId));
    const sessions = await this.cache.getMany<StoredSession>(
      ids.map(sessionKey),
    );

    const live: { id: string; session: StoredSession }[] = [];
    const expired: string[] = [];
    ids.forEach((id, index) => {
      const session = sessions[index];
      if (session) live.push({ id, session });
      else expired.push(id);
    });

    await this.cache.zRem(userSessionsKey(userId), ...expired);
    return live;
  }

  private async enforceSessionCap(userId: number): Promise<void> {
    const sessions = await this.liveSessions(userId);
    const excess = sessions.slice(
      0,
      Math.max(sessions.length - SESSION.maxPerUser, 0),
    );

    for (const { id } of excess) {
      await this.revoke(userId, id);
    }
  }

  private async issueTokens(
    userId: number,
    sessionId: string,
    secret: string,
  ): Promise<TokenPair> {
    const payload: JwtPayload = { sub: String(userId), sid: sessionId };
    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      refreshToken: `${sessionId}.${secret}`,
      sessionExpiry: Math.floor(Date.now() / 1000) + SESSION.accessTokenTtl,
    };
  }
}

const newSecret = () => randomBytes(32).toString('base64url');
