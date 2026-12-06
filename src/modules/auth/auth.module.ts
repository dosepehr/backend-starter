import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { Env } from '@/config/env.validation';
import { UsersModule } from '../users/users.module';
import { SESSION } from './auth.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './services/auth.service';
import { OtpService } from './services/otp.service';
import { SessionService } from './services/session.service';

@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: { algorithm: 'HS256', expiresIn: SESSION.accessTokenTtl },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, OtpService, SessionService],
  // AuthGuard (registered globally in AppModule) needs SessionService;
  // the admin panel login needs AuthService.
  exports: [AuthService, SessionService],
})
export class AuthModule {}
