import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientInfo } from '@/common/decorators/client-info.decorator';
import { ErrorCode } from '@/common/exceptions/error-code.enum';
import { TooManyRequestsException } from '@/common/exceptions/too-many-requests.exception';
import {
  hashPassword,
  verifyPassword,
  verifyPasswordConstantTime,
} from '@/common/utils/hash';
import { CacheService } from '@/infrastructure/cache/cache.service';
import { User } from '@/modules/users/entities/user.entity';
import { UsersService } from '@/modules/users/users.service';
import { LOGIN_LOCK, PENDING_SIGNUP_TTL } from '../auth.constants';
import { LoginDto } from '../dto/login.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { SignupDetailsDto } from '../dto/signup-details.dto';
import { UpdateMeDto } from '../dto/update-me.dto';
import { VerifyOtpDto } from '../dto/verify-otp.dto';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { TokenPair } from '../interfaces/token.interface';
import { OtpService } from './otp.service';
import { SessionService, SessionView } from './session.service';

interface PendingSignup {
  name: string;
  passwordHash: string;
}

/** `{ otp }` outside production so flows can be tested without SMS; `{}` in production. */
type DevOtp = { otp?: string };

const signupKey = (mobile: string) => `signup:${mobile}`;
const loginFailuresKey = (mobile: string) => `login:failures:${mobile}`;

/** Signup, login, password and profile flows. Token/session mechanics live in SessionService. */
@Injectable()
export class AuthService {
  private readonly exposeOtp: boolean;

  constructor(
    private readonly usersService: UsersService,
    private readonly cache: CacheService,
    private readonly otpService: OtpService,
    private readonly sessionService: SessionService,
    config: ConfigService,
  ) {
    this.exposeOtp = config.get('NODE_ENV') !== 'production';
  }

  // Signup

  async startSignup(dto: SignupDetailsDto): Promise<DevOtp> {
    await this.usersService.assertAvailable({
      mobile: dto.mobile,
      name: dto.name,
    });

    const pending: PendingSignup = {
      name: dto.name,
      passwordHash: await hashPassword(dto.password),
    };
    await this.cache.set(signupKey(dto.mobile), pending, PENDING_SIGNUP_TTL);

    return this.sendOtp('signup', dto.mobile);
  }

  async completeSignup(
    dto: VerifyOtpDto,
    client: ClientInfo,
  ): Promise<TokenPair> {
    await this.otpService.verify('signup', dto.mobile, dto.otp);

    const pending = await this.cache.get<PendingSignup>(signupKey(dto.mobile));
    if (!pending) throw signupExpired();

    // Re-checked: the name or mobile may have been taken since step 1.
    await this.usersService.assertAvailable({
      mobile: dto.mobile,
      name: pending.name,
    });
    const user = await this.usersService.create({
      mobile: dto.mobile,
      name: pending.name,
      password: pending.passwordHash,
    });
    await this.cache.del(signupKey(dto.mobile));

    return this.sessionService.create(user.id, client);
  }

  // Login

  /** Tells the client which flow to show; existing users are sent a login OTP. */
  async checkMobile(
    mobile: string,
  ): Promise<{ action: 'login' | 'signup' } & DevOtp> {
    if (!(await this.usersService.findByMobile(mobile))) {
      return { action: 'signup' };
    }
    return { action: 'login', ...(await this.sendOtp('login', mobile)) };
  }

  async resendOtp(
    mobile: string,
    purpose: 'login' | 'signup',
  ): Promise<DevOtp> {
    if (purpose === 'login') {
      await this.usersService.getByMobile(mobile);
    } else {
      await this.usersService.assertAvailable({ mobile });
      if (!(await this.cache.exists(signupKey(mobile)))) throw signupExpired();
    }
    return this.sendOtp(purpose, mobile);
  }

  async login(dto: LoginDto, client: ClientInfo): Promise<TokenPair> {
    const user = await this.validateCredentials(dto.mobile, dto.password);
    return this.sessionService.create(user.id, client);
  }

  async loginWithOtp(
    dto: VerifyOtpDto,
    client: ClientInfo,
  ): Promise<TokenPair> {
    await this.otpService.verify('login', dto.mobile, dto.otp);
    const user = await this.usersService.getByMobile(dto.mobile);
    return this.sessionService.create(user.id, client);
  }

  /**
   * Checks mobile + password with a lockout after LOGIN_LOCK.maxFailures
   * failures. Also used by the admin panel login.
   */
  async validateCredentials(mobile: string, password: string): Promise<User> {
    const failuresKey = loginFailuresKey(mobile);
    const failures = (await this.cache.get<number>(failuresKey)) ?? 0;
    if (failures >= LOGIN_LOCK.maxFailures) {
      throw new TooManyRequestsException(
        'Account temporarily locked. Try again in 15 minutes.',
        { errorCode: ErrorCode.ACCOUNT_LOCKED },
      );
    }

    const user = await this.usersService.findWithPassword({ mobile });
    const valid = await verifyPasswordConstantTime(password, user?.password);
    if (!user || !valid) {
      await this.cache.increment(failuresKey, LOGIN_LOCK.window);
      throw new UnauthorizedException('Invalid credentials', {
        errorCode: ErrorCode.INVALID_CREDENTIALS,
      });
    }

    await this.cache.del(failuresKey);
    return user;
  }

  // Sessions

  refresh(refreshToken: string, client: ClientInfo): Promise<TokenPair> {
    return this.sessionService.refresh(refreshToken, client);
  }

  async logout(user: AuthenticatedUser): Promise<void> {
    await this.sessionService.revoke(user.id, user.sessionId);
  }

  getSessions(user: AuthenticatedUser): Promise<SessionView[]> {
    return this.sessionService.list(user.id, user.sessionId);
  }

  async revokeSession(
    user: AuthenticatedUser,
    sessionId: string,
  ): Promise<void> {
    if (!(await this.sessionService.revoke(user.id, sessionId))) {
      throw new NotFoundException('Session not found', {
        errorCode: ErrorCode.SESSION_NOT_FOUND,
      });
    }
  }

  // Password

  async forgotPassword(mobile: string): Promise<DevOtp> {
    await this.usersService.getByMobile(mobile);
    return this.sendOtp('reset', mobile);
  }

  /** Sets a new password, signs out every device and starts a fresh session. */
  async resetPassword(
    dto: ResetPasswordDto,
    client: ClientInfo,
  ): Promise<TokenPair> {
    await this.otpService.verify('reset', dto.mobile, dto.otp);
    const user = await this.usersService.getByMobile(dto.mobile);

    await this.usersService.setPassword(
      user.id,
      await hashPassword(dto.newPassword),
    );
    await this.sessionService.revokeAll(user.id);

    return this.sessionService.create(user.id, client);
  }

  // Profile

  getMe(user: AuthenticatedUser): Promise<User> {
    return this.usersService.getById(user.id);
  }

  /** Updates name/email and, when given, the password (other devices are signed out). */
  async updateMe(user: AuthenticatedUser, dto: UpdateMeDto): Promise<User> {
    if (dto.newPassword) {
      // UpdateMeDto requires oldPassword whenever newPassword is sent.
      await this.changePassword(user, dto.oldPassword ?? '', dto.newPassword);
    }
    return this.usersService.updateProfile(user.id, {
      name: dto.name,
      email: dto.email,
    });
  }

  private async changePassword(
    user: AuthenticatedUser,
    oldPassword: string,
    newPassword: string,
  ): Promise<void> {
    const current = await this.usersService.findWithPassword({ id: user.id });
    if (!current || !(await verifyPassword(oldPassword, current.password))) {
      // 400, not 401: a 401 would make clients drop the (valid) session.
      throw new BadRequestException(
        {
          message: 'Old password is incorrect',
          errors: { oldPassword: ['Old password is incorrect'] },
        },
        { errorCode: ErrorCode.WRONG_PASSWORD },
      );
    }

    await this.usersService.setPassword(
      user.id,
      await hashPassword(newPassword),
    );
    await this.sessionService.revokeAll(user.id, { except: user.sessionId });
  }

  private async sendOtp(
    purpose: 'login' | 'signup' | 'reset',
    mobile: string,
  ): Promise<DevOtp> {
    const code = await this.otpService.send(purpose, mobile);
    return this.exposeOtp ? { otp: code } : {};
  }
}

const signupExpired = () =>
  new NotFoundException(
    'Signup data not found or expired. Please submit signup details again.',
    { errorCode: ErrorCode.SIGNUP_EXPIRED },
  );
