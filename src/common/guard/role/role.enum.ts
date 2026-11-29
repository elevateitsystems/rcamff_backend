/**
 * User roles, stored in `users.type`.
 *
 * - super_admin: platform owner, full access, the only role that can manage admins
 * - admin: manages content and users (except admins / super admins)
 * - student / educator / healthcare_professional: app users, mirrors `users.account_type`
 */
export enum Role {
  SUPER_ADMIN = 'super_admin',
  ADMIN = 'admin',
  STUDENT = 'student',
  EDUCATOR = 'educator',
  HEALTHCARE_PROFESSIONAL = 'healthcare_professional',
}

export const ADMIN_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.ADMIN];

export const MEMBER_ROLES: readonly Role[] = [
  Role.STUDENT,
  Role.EDUCATOR,
  Role.HEALTHCARE_PROFESSIONAL,
];

/** Role given to users who sign up without choosing an account type (e.g. social login). */
export const DEFAULT_ROLE = Role.STUDENT;

export function isValidRole(type: unknown): type is Role {
  return Object.values(Role).includes(type as Role);
}

export function isAdminRole(type: unknown): boolean {
  return ADMIN_ROLES.includes(type as Role);
}

export function isMemberRole(type: unknown): boolean {
  return MEMBER_ROLES.includes(type as Role);
}
