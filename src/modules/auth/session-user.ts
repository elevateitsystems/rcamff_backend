import type { AccountType, PlanId, Prisma, UserStatus } from '@prisma/client';
import { publicRole } from './auth.types';

/** The signed-in user as the frontend sees it (`lib/session.ts` → SessionUser). No credentials. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  /** Null for admins (they are seeded, not registered, and have no sign-up profile). */
  accountType: AccountType | null;
  profession: string;
  institution: string;
  studyYear: string;
  experience: string;
  goal: string;
  onboarded: boolean;
  /** Null for admins: they have full access regardless of plan. */
  plan: PlanId | null;
  planStartedAt: string | null;
  status: UserStatus;
}

/** Selects exactly the columns needed — never the password hash. */
export const sessionUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  accountType: true,
  profession: true,
  institution: true,
  studyYear: true,
  experience: true,
  plan: true,
  planStartedAt: true,
  status: true,
} satisfies Prisma.UserSelect;

type SessionUserRow = Prisma.UserGetPayload<{
  select: typeof sessionUserSelect;
}>;

export function toSessionUser(u: SessionUserRow): SessionUser {
  const role = publicRole(u.role);
  const admin = role === 'admin';
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role,
    accountType: admin ? null : (u.accountType ?? 'student'),
    profession: u.profession ?? '',
    institution: u.institution ?? '',
    studyYear: u.studyYear ?? '',
    experience: u.experience ?? '',
    goal: '',
    onboarded: true, // there is no onboarding step
    plan: admin ? null : u.plan,
    planStartedAt: admin
      ? null
      : (u.planStartedAt?.toISOString().slice(0, 10) ?? null),
    status: u.status,
  };
}
