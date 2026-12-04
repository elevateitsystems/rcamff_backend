import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { institutionError } from '../auth/profile-rules';
import {
  SessionUser,
  sessionUserSelect,
  toSessionUser,
} from '../auth/session-user';
import type { UpdateProfileDto, UserSettingsDto } from './dto/me.dto';

const settingsSelect = {
  defaultMode: true,
  coachGuidance: true,
  dailyGoal: true,
  practiceReminders: true,
  feedbackReady: true,
  newCases: true,
  weeklySummary: true,
  reducedMotion: true,
  studyGoal: true,
  learningObjectives: true,
  focusRegions: true,
  examDate: true,
} satisfies Prisma.UserSettingsSelect;

export type UserSettingsView = Prisma.UserSettingsGetPayload<{
  select: typeof settingsSelect;
}>;

/** True when the string is a real calendar date (rejects 2027-02-30). */
const isRealDate = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<SessionUser> {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { accountType: true },
    });
    if (!current) throw AppException.unauthenticated();
    const type = current.accountType;

    if (dto.institution !== undefined) {
      const err = institutionError(type, dto.institution);
      if (err) throw AppException.badRequest(err, { institution: err });
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.profession !== undefined) data.profession = dto.profession || null;
    if (dto.institution !== undefined)
      data.institution = dto.institution || null;
    // Fields that don't belong to the account type are ignored, not stored.
    if (dto.studyYear !== undefined && (type === 'student' || type === null))
      data.studyYear = dto.studyYear || null;
    if (dto.experience !== undefined && type === 'professional')
      data.experience = dto.experience || null;

    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: sessionUserSelect,
    });
    return toSessionUser(user);
  }

  async getSettings(userId: string): Promise<UserSettingsView> {
    // Created at sign-up; upsert covers accounts made another way (e.g. seed:admin).
    return this.prisma.userSettings.upsert({
      where: { userId },
      create: { userId },
      update: {},
      select: settingsSelect,
    });
  }

  async replaceSettings(
    userId: string,
    dto: UserSettingsDto,
  ): Promise<UserSettingsView> {
    if (dto.examDate && !isRealDate(dto.examDate))
      throw AppException.badRequest('Exam date must be a valid date.', {
        examDate: 'Exam date must be a valid date.',
      });
    const data = {
      ...dto,
      learningObjectives: [
        ...new Set(dto.learningObjectives.map((o) => o.trim()).filter(Boolean)),
      ],
    };
    return this.prisma.userSettings.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
      select: settingsSelect,
    });
  }
}
