import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { Role } from './role.enum';
import { UserRepository } from '../../repository/user/user.repository';

jest.mock('../../repository/user/user.repository', () => ({
  UserRepository: { getUserDetails: jest.fn() },
}));

const getUserDetails = UserRepository.getUserDetails as jest.Mock;

function contextFor(user: any): ExecutionContext {
  return {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  function requireRoles(roles: Role[] | undefined) {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(roles);
  }

  beforeEach(() => getUserDetails.mockReset());

  it('allows routes without @Roles', async () => {
    requireRoles(undefined);
    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).resolves.toBe(true);
  });

  it('allows admin on admin routes', async () => {
    requireRoles([Role.ADMIN]);
    getUserDetails.mockResolvedValue({ type: Role.ADMIN });
    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).resolves.toBe(true);
  });

  it('allows super_admin on any role-protected route', async () => {
    requireRoles([Role.EDUCATOR]);
    getUserDetails.mockResolvedValue({ type: Role.SUPER_ADMIN });
    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).resolves.toBe(true);
  });

  it.each([Role.STUDENT, Role.EDUCATOR, Role.HEALTHCARE_PROFESSIONAL])(
    'forbids %s on admin routes',
    async (type) => {
      requireRoles([Role.ADMIN]);
      getUserDetails.mockResolvedValue({ type });
      await expect(guard.canActivate(contextFor({ userId: 'u1' }))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    },
  );

  it('does not substring-match roles (e.g. "not_admin")', async () => {
    requireRoles([Role.ADMIN]);
    getUserDetails.mockResolvedValue({ type: 'not_admin' });
    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies when there is no authenticated user', async () => {
    requireRoles([Role.ADMIN]);
    await expect(guard.canActivate(contextFor(undefined))).resolves.toBe(false);
  });
});
