import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type User, type UserStatus } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { isAdminRole, publicRole, type AuthContext } from '../auth/auth.types';
import { SessionService } from '../auth/session.service';
import type {
  CreateAdminDto,
  MemberListQuery,
  MemberView,
} from './dto/admin-members.dto';

/** Upper bound for one members page; the admin UI filters client-side. */
const MAX_MEMBERS = 5000;

const memberSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  accountType: true,
  plan: true,
  status: true,
  createdAt: true,
  lastActiveAt: true,
  passwordHash: true,
} satisfies Prisma.UserSelect;
type MemberRow = Pick<User, keyof typeof memberSelect>;

export const toMemberView = (u: MemberRow): MemberView => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: publicRole(u.role),
  superAdmin: u.role === 'super_admin',
  ...(u.accountType ? { accountType: u.accountType } : {}),
  plan: u.plan,
  status: u.status,
  joinedAt: u.createdAt.toISOString(),
  ...(u.lastActiveAt ? { lastActiveAt: u.lastActiveAt.toISOString() } : {}),
  canSignIn: !!u.passwordHash,
});

/** User accounts: students and admins (UM1, UM2, UM4). Faculty are managed separately. */
@Injectable()
export class AdminMembersService {
  private readonly logger = new Logger(AdminMembersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  /** UM1. */
  async list(query: MemberListQuery): Promise<MemberView[]> {
    const rows = await this.prisma.user.findMany({
      where: {
        ...(query.role
          ? {
              role:
                query.role === 'admin'
                  ? { in: ['admin', 'super_admin'] }
                  : 'student',
            }
          : {}),
        status: query.status,
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { email: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_MEMBERS,
      select: memberSelect,
    });
    return rows.map(toMemberView);
  }

  /** UM2 — super admin only; the new admin chooses a password from the emailed link. */
  async createAdmin(
    actor: AuthContext,
    dto: CreateAdminDto,
  ): Promise<MemberView> {
    if (actor.role !== 'super_admin')
      throw AppException.forbidden('Only a super admin can add admins.');
    let user: MemberRow;
    try {
      user = await this.prisma.user.create({
        data: { name: dto.name, email: dto.email, role: 'admin', plan: 'free' },
        select: memberSelect,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw AppException.conflict(
          ErrorCode.EMAIL_TAKEN,
          'Another member already uses this email address.',
        );
      throw e;
    }
    try {
      await this.auth.sendAccountSetup(user);
    } catch (e) {
      this.logger.warn(
        `account setup email not queued: ${(e as Error).message}`,
      );
    }
    return toMemberView(user);
  }

  /** Sends a new set-your-password link to an admin who has not chosen a password yet. */
  async resendSetupLink(actor: AuthContext, id: string): Promise<void> {
    if (actor.role !== 'super_admin')
      throw AppException.forbidden('Only a super admin can send setup links.');
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: memberSelect,
    });
    if (!u) throw AppException.notFound('Member not found.');
    if (u.passwordHash || !isAdminRole(u.role))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This member already has a password. They can use “Forgot password” to reset it.',
      );
    if (u.status === 'suspended')
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Restore this member before sending a setup link.',
      );
    await this.auth.sendAccountSetup(u);
  }

  /** UM4 — suspending signs the member out everywhere. */
  async setStatus(
    actor: AuthContext,
    id: string,
    status: UserStatus,
  ): Promise<MemberView> {
    if (id === actor.userId)
      throw AppException.forbidden(
        "You can't change the status of your own account.",
      );
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { role: true },
    });
    if (!target) throw AppException.notFound('Member not found.');
    if (isAdminRole(target.role) && actor.role !== 'super_admin')
      throw AppException.forbidden(
        'Only a super admin can suspend or restore admins.',
      );

    const u = await this.prisma.user.update({
      where: { id },
      data: { status },
      select: memberSelect,
    });
    if (status === 'suspended') await this.sessions.revokeAllForUser(id);
    return toMemberView(u);
  }
}
