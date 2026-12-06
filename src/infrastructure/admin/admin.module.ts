import { HttpException, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getDataSourceToken } from '@nestjs/typeorm';
import { BaseEntity, DataSource } from 'typeorm';
import type { Env } from '@/config/env.validation';
import { AuthModule } from '@/modules/auth/auth.module';
import { AuthService } from '@/modules/auth/services/auth.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { FileResource } from './resources/file.resource';
import { UserResource } from './resources/user.resource';

export const ADMIN_ROOT_PATH = '/admin';

// AdminJS packages are ESM-only, so they are loaded with dynamic import().
const loadAdminJs = Promise.all([
  import('@adminjs/nestjs'),
  import('adminjs'),
  import('@adminjs/typeorm'),
]).then(([{ AdminModule }, { default: AdminJS }, { Database, Resource }]) => {
  AdminJS.registerAdapter({ Database, Resource });
  return AdminModule;
});

/**
 * AdminJS panel at /admin with its own cookie session (ADMIN users only).
 * It is a plain Express router: Nest guards, interceptors and filters do not
 * apply to it.
 */
@Module({
  imports: [
    loadAdminJs.then((AdminJsModule) =>
      AdminJsModule.createAdminAsync({
        imports: [AuthModule],
        inject: [ConfigService, getDataSourceToken(), AuthService],
        useFactory: (
          config: ConfigService<Env, true>,
          dataSource: DataSource,
          authService: AuthService,
        ) => {
          // The AdminJS TypeORM adapter works through BaseEntity statics.
          BaseEntity.useDataSource(dataSource);
          const sessionSecret = config.get('ADMIN_SESSION_SECRET', {
            infer: true,
          });

          return {
            adminJsOptions: {
              rootPath: ADMIN_ROOT_PATH,
              resources: [UserResource, FileResource],
              branding: {
                companyName: 'Nest Starter',
                withMadeWithLove: false,
              },
            },
            auth: {
              // AdminJS calls the login field "email"; we use the mobile number.
              authenticate: async (mobile: string, password: string) => {
                try {
                  // Same lockout as the API login.
                  const user = await authService.validateCredentials(
                    mobile,
                    password,
                  );
                  return user.role === UserRole.ADMIN
                    ? { email: user.mobile, role: user.role }
                    : null;
                } catch (error: unknown) {
                  // Wrong credentials or locked: AdminJS shows "invalid credentials".
                  if (error instanceof HttpException) return null;
                  throw error;
                }
              },
              cookieName: 'adminjs',
              cookiePassword: sessionSecret,
            },
            sessionOptions: {
              secret: sessionSecret,
              resave: false,
              saveUninitialized: false,
              cookie: {
                httpOnly: true,
                sameSite: 'lax',
                secure:
                  config.get('NODE_ENV', { infer: true }) === 'production',
                maxAge: 8 * 60 * 60 * 1000,
              },
            },
          };
        },
      }),
    ),
  ],
})
export class AdminModule {}
