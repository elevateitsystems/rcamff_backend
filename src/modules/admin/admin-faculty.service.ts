import { Injectable } from '@nestjs/common';
import { Prisma, type Faculty } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { slugify } from '../content/content.constants';
import type {
  CreateFacultyDto,
  FacultyCreditsResponse,
  FacultyListQuery,
  FacultyView,
  UpdateFacultyDto,
} from './dto/admin-faculty.dto';

const withCounts = {
  _count: { select: { contributedCases: true, reviewedCases: true } },
} as const;
type FacultyRow = Faculty & {
  _count: { contributedCases: number; reviewedCases: number };
};

export const toFacultyView = (f: FacultyRow): FacultyView => ({
  id: f.id,
  name: f.name,
  email: f.email,
  credentials: f.credentials,
  designation: f.designation,
  founding: !!f.designation && f.founding,
  active: f.active,
  caseCount: f._count.contributedCases + f._count.reviewedCases,
  createdAt: f.createdAt.toISOString(),
});

const emailTaken = () =>
  AppException.conflict(
    ErrorCode.CONFLICT,
    'Another faculty member already uses this email address.',
  );

/** Faculty credited on cases (contributors / reviewers). Not user accounts. */
@Injectable()
export class AdminFacultyService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: FacultyListQuery): Promise<FacultyView[]> {
    const rows = await this.prisma.faculty.findMany({
      where: {
        designation: query.designation,
        ...(query.status ? { active: query.status === 'active' } : {}),
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { email: { contains: query.q, mode: 'insensitive' } },
                { credentials: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      include: withCounts,
    });
    return rows.map(toFacultyView);
  }

  async get(id: string): Promise<FacultyView> {
    const f = await this.prisma.faculty.findUnique({
      where: { id },
      include: withCounts,
    });
    if (!f) throw AppException.notFound('Faculty member not found.');
    return toFacultyView(f);
  }

  async create(dto: CreateFacultyDto): Promise<FacultyView> {
    const designation = dto.designation ?? null;
    const base = `fac-${slugify(dto.name)}`.slice(0, 50);
    for (let i = 0; ; i++) {
      const id =
        i === 0
          ? base
          : `${base.slice(0, 43)}-${randomBytes(3).toString('hex')}`;
      try {
        const f = await this.prisma.faculty.create({
          data: {
            id,
            name: dto.name,
            email: dto.email || null,
            credentials: dto.credentials ?? '',
            designation,
            founding: !!designation && !!dto.founding,
          },
          include: withCounts,
        });
        return toFacultyView(f);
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
  }

  async update(id: string, dto: UpdateFacultyDto): Promise<FacultyView> {
    const current = await this.prisma.faculty.findUnique({ where: { id } });
    if (!current) throw AppException.notFound('Faculty member not found.');
    const designation =
      dto.designation === undefined ? current.designation : dto.designation;
    try {
      const f = await this.prisma.faculty.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.email !== undefined ? { email: dto.email || null } : {}),
          ...(dto.credentials !== undefined
            ? { credentials: dto.credentials }
            : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
          designation,
          founding: !!designation && (dto.founding ?? current.founding),
        },
        include: withCounts,
      });
      return toFacultyView(f);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw emailTaken();
      throw e;
    }
  }

  /** Only members with no case credits can be deleted; others are set inactive instead. */
  async remove(id: string): Promise<void> {
    const f = await this.get(id);
    if (f.caseCount)
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        `${f.name} is credited on ${f.caseCount} case${f.caseCount === 1 ? '' : 's'}. Set them inactive instead, or change those cases first.`,
      );
    await this.prisma.faculty.delete({ where: { id } });
  }

  async credits(id: string): Promise<FacultyCreditsResponse> {
    await this.get(id);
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
}
