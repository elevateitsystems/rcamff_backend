import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { UserRole } from '@prisma/client';
import type { Request } from 'express';
import type { AuthContext } from '../auth.types';

export const IS_PUBLIC = 'auth:isPublic';
export const ALLOW_SUSPENDED = 'auth:allowSuspended';
export const ROLES = 'auth:roles';

/** Route needs no session. Everything else requires one (secure by default). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const OPTIONAL_AUTH = 'auth:optional';

/** Public route that also reads the session when one is present (`req.auth` may be undefined). */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH, true);

/** Injects `req.auth` or undefined — for @OptionalAuth() routes. */
export const MaybeAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext | undefined =>
    ctx.switchToHttp().getRequest<Request>().auth,
);

/** Suspended users may still call this route (e.g. logout). */
export const AllowSuspended = () => SetMetadata(ALLOW_SUSPENDED, true);

/**
 * Restrict to roles. `super_admin` always passes; `admin` also admits super_admin.
 * Example: `@Roles('admin')`
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** Injects the authenticated context (`req.auth`). */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext =>
    ctx.switchToHttp().getRequest<Request>().auth!,
);
