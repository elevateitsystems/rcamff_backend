import type { UserRole, UserStatus } from '@prisma/client';

/** Attached to `req.auth` for every authenticated request. Always derived from the session, never from client input. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  role: UserRole;
  status: UserStatus;
}

/** Roles that may access admin endpoints. */
export const ADMIN_ROLES: readonly UserRole[] = ['admin', 'super_admin'];

export const isAdminRole = (role: UserRole) => ADMIN_ROLES.includes(role);

/** The frontend knows student and admin; super_admin is shown as admin. */
export const publicRole = (role: UserRole): 'student' | 'admin' =>
  role === 'student' ? 'student' : 'admin';
