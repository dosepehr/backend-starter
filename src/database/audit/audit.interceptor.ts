import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable } from 'rxjs';
import { auditContext } from './audit.context';

/** Runs the handler inside an audit context holding the authenticated user's id. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { user } = context.switchToHttp().getRequest<Request>();

    return new Observable((subscriber) =>
      auditContext.run({ userId: user?.id ?? null }, () =>
        next.handle().subscribe(subscriber),
      ),
    );
  }
}
