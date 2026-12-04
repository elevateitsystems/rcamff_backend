import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { AppException } from '../../../common/errors/app.exception';
import { ROLES } from '../decorators/auth.decorators';

/** Runs after SessionAuthGuard. Exact role match; super_admin passes everything; admin routes admit super_admin. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      ROLES,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;

    const role = context.switchToHttp().getRequest<Request>().auth?.role;
    if (!role) throw AppException.unauthenticated();
    if (role === 'super_admin' || required.includes(role)) return true;
    throw AppException.forbidden();
  }
}
