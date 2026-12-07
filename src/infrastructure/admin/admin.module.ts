import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getDataSourceToken } from '@nestjs/typeorm';
import { BaseEntity, DataSource } from 'typeorm';
import type { Env } from '@/config/env.validation';
import { AuthModule } from '@/modules/auth/auth.module';
import { AuthService } from '@/modules/auth/services/auth.service';
import { adminAuthenticator } from './admin-access';
import { FileResource } from './resources/file.resource';
import { buildUserResource } from './resources/user.resource';

export const ADMIN_ROOT_PATH = '/admin';

// AdminJS packages are ESM-only, so they are loaded with dynamic import().
const loadAdminJs = Promise.all([
  import('@adminjs/nestjs'),
  import('adminjs'),
  import('@adminjs/typeorm'),
]).then(([{ AdminModule }, { default: AdminJS }, { Database, Resource }]) => {
  AdminJS.registerAdapter({ Database, Resource });

  const editHandler = AdminJS.ACTIONS.edit.handler;
  if (typeof editHandler !== 'function') {
    throw new Error('AdminJS default edit handler not found');
  }
  return { AdminModule, editHandler };
});

/**
 * AdminJS panel at /admin with its own cookie session (ADMIN users only).
 * It is a plain Express router: Nest guards, interceptors and filters do not
 * apply to it.
 */
@Module({
  imports: [
    loadAdminJs.then(({ AdminModule: AdminJsModule, editHandler }) =>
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
              resources: [buildUserResource(editHandler), FileResource],
              branding: {
                companyName: 'Nest Starter',
                withMadeWithLove: false,
              },
            },
            auth: {
              // AdminJS calls the login field "email"; we use the mobile number.
              authenticate: adminAuthenticator(authService),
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
