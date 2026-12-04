import type { AccountType } from '@prisma/client';
import type { FieldErrors } from '../../common/errors/app.exception';
import {
  EDUCATOR_ROLES,
  EXPERIENCE_RANGES,
  INSTITUTIONS,
  PROFESSIONS,
  STUDY_YEARS,
} from './profile-options';

export interface ProfileInput {
  profession?: string;
  institution?: string;
  studyYear?: string;
  experience?: string;
}

export interface NormalisedProfile {
  profession: string;
  institution: string | null;
  studyYear: string | null;
  experience: string | null;
}

const has = (list: readonly string[], v?: string) => !!v && list.includes(v);

/**
 * Sign-up rules per account type (BUSINESS_LOGIC §14, SignupForm.tsx).
 * Returns the stored values, or field errors plus the form-level message the frontend shows.
 */
export function checkSignupProfile(
  type: AccountType,
  p: ProfileInput,
):
  | { ok: true; value: NormalisedProfile }
  | { ok: false; message: string; fields: FieldErrors } {
  const fields: FieldErrors = {};

  if (type === 'student') {
    if (!has(PROFESSIONS, p.profession))
      fields.profession = 'Select your field of study.';
    if (!has(STUDY_YEARS, p.studyYear))
      fields.studyYear = 'Select your year of study.';
  } else if (type === 'educator') {
    if (!has(EDUCATOR_ROLES, p.profession))
      fields.profession = 'Select your role.';
  } else if (!has(PROFESSIONS, p.profession)) {
    fields.profession = 'Select your profession.';
  }

  if (type !== 'professional' && !has(INSTITUTIONS, p.institution))
    fields.institution = p.institution
      ? 'Please select an institution from the list.'
      : 'Select your institution.';
  if (
    type === 'professional' &&
    p.experience &&
    !has(EXPERIENCE_RANGES, p.experience)
  )
    fields.experience = 'Select a valid experience range.';

  if (Object.keys(fields).length) {
    const message =
      fields.institution === 'Please select an institution from the list.'
        ? fields.institution
        : type === 'student'
          ? 'Please complete your student details.'
          : type === 'educator'
            ? 'Please complete your educator details.'
            : 'Please select your profession.';
    return { ok: false, message, fields };
  }

  return {
    ok: true,
    value: {
      profession: p.profession!,
      institution: p.institution || null,
      studyYear: type === 'student' ? p.studyYear! : null,
      experience: type === 'professional' ? p.experience || null : null,
    },
  };
}

/** Institution rule for profile edits: students and educators must pick from the list. */
export function institutionError(
  type: AccountType | null,
  institution: string,
): string | null {
  if (type === 'student' || type === 'educator')
    return has(INSTITUTIONS, institution)
      ? null
      : 'Please select an institution from the list.';
  return null;
}
