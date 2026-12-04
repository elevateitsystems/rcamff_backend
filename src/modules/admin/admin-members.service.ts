import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type User, type UserStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { isAdminRole, publicRole, type AuthContext } from '../auth/auth.types';
import { SessionService } from '../auth/session.service';
import { slugify } from '../content/content.constants';
import type {
  CreateMemberDto,
  MemberCreditsResponse,
  MemberListQuery,
  MemberView,
  UpdateMemberDto,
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
  credentials: true,
  designation: true,
  founding: true,
  passwordHash: true,
} satisfies Prisma.UserSelect;
type MemberRow = Pick<User, keyof typeof memberSelect>;

export const toMemberView = (u: MemberRow): MemberView => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: publicRole(u.role),
  ...(u.accountType ? { accountType: u.accountType } : {}),
  plan: u.plan,
  status: u.status,
  joinedAt: u.createdAt.toISOString(),
  ...(u.lastActiveAt ? { lastActiveAt: u.lastActiveAt.toISOString() } : {}),
  ...(u.credentials ? { credentials: u.credentials } : {}),
  ...(u.designation
    ? { designation: u.designation, founding: u.founding }
    : {}),
  canSignIn: !!u.passwordHash,
});

const emailTaken = () =>
  AppException.conflict(
    ErrorCode.EMAIL_TAKEN,
    'Another member already uses this email address.',
  );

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
                  : query.role,
            }
          : {}),
        status: query.status,
        designation: query.designation,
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

  private async find(id: string): Promise<MemberRow> {
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: memberSelect,
    });
    if (!u) throw AppException.notFound('Member not found.');
    return u;
  }

  /** UM2 — faculty record (educator, no login) or an admin (emailed a set-password link). */
  async create(actor: AuthContext, dto: CreateMemberDto): Promise<MemberView> {
    if (dto.role === 'admin' && actor.role !== 'super_admin')
      throw AppException.forbidden('Only a super admin can add admins.');
    if (await this.prisma.user.count({ where: { email: dto.email } }))
      throw emailTaken();

    const designation = dto.designation ?? null;
    let user: MemberRow | undefined;
    for (let i = 0; !user; i++) {
      const base = `fac-${slugify(dto.name)}`.slice(0, 40);
      const id =
        i === 0
          ? base
          : `${base.slice(0, 33)}-${randomBytes(3).toString('hex')}`;
      try {
        user = await this.prisma.user.create({
          data: {
            id,
            name: dto.name,
            email: dto.email,
            role: dto.role,
            plan: 'free',
            credentials: dto.credentials || null,
            designation,
            founding: !!designation && !!dto.founding,
          },
          select: memberSelect,
        });
      } catch (e) {
        if (
          !(e instanceof Prisma.PrismaClientKnownRequestError) ||
          e.code !== 'P2002'
        )
          throw e;
        if (String(e.meta?.target ?? '').includes('email')) throw emailTaken();
        if (i >= 4) throw e;
      }
    }

    if (dto.role === 'admin') {
      try {
        await this.auth.sendAccountSetup(user);
      } catch (e) {
        this.logger.warn(
          `account setup email not queued: ${(e as Error).message}`,
        );
      }
    }
    return toMemberView(user);
  }

  /** UM3. */
  async update(
    actor: AuthContext,
    id: string,
    dto: UpdateMemberDto,
  ): Promise<MemberView> {
    const target = await this.find(id);
    if (target.role === 'super_admin' && actor.role !== 'super_admin')
      throw AppException.forbidden(
        'Only a super admin can change this account.',
      );

    if (target.role === 'student' && dto.designation)
      throw AppException.badRequest('Students cannot receive a designation.', {
        designation: 'Students cannot receive a designation.',
      });

    // Name and email belong to the account holder once they can sign in.
    const identityChange =
      (dto.name !== undefined && dto.name !== target.name) ||
      (dto.email !== undefined && dto.email !== target.email);
    if (identityChange && target.passwordHash)
      throw AppException.badRequest(
        'Name and email can only be changed for faculty records without a login.',
      );

    const designation =
      dto.designation === undefined ? target.designation : dto.designation;
    const founding = !!designation && (dto.founding ?? target.founding);

    try {
      const u = await this.prisma.user.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.credentials !== undefined
            ? { credentials: dto.credentials || null }
            : {}),
          designation,
          founding,
        },
        select: memberSelect,
      });
      return toMemberView(u);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw emailTaken();
      throw e;
    }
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
    const target = await this.find(id);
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

  /** UM5. */
  async credits(id: string): Promise<MemberCreditsResponse> {
    await this.find(id);
    const cases = await this.prisma.case.findMany({
      where: { OR: [{ contributorId: id }, { reviewerId: id }] },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        contributorId: true,
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return {
      cases: cases.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        status: c.status,
        as: c.contributorId === id ? 'contributor' : 'reviewer',
      })),
    };
  }

  /** UM6 — contributor / reviewer picker. */
  async faculty() {
    const rows = await this.prisma.user.findMany({
      where: { role: { not: 'student' }, status: 'active' },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        credentials: true,
        designation: true,
        founding: true,
      },
    });
    return {
      members: rows.map((u) => ({
        id: u.id,
        name: u.name,
        credentials: u.credentials ?? '',
        designation: u.designation,
        founding: !!u.designation && u.founding,
      })),
    };
  }
}
