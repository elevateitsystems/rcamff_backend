import { CASE_REGIONS } from '../content/content.constants';

/**
 * Option lists used by the sign-up and profile forms.
 * Mirrors the frontend (`lib/institutions.ts`, `SignupForm.tsx`, `lib/demo-data.ts`);
 * keep both sides in sync when a list changes.
 */

export const INSTITUTION_NOT_LISTED = 'Institution not listed';

export const INSTITUTIONS: readonly string[] = [
  'Auckland University of Technology',
  'Australian Chiropractic College (ACC) Adelaide',
  'Australian Chiropractic College (ACC) Melbourne',
  'Central Queensland University (CQU)',
  'Curtin University',
  'Macquarie University',
  'Monash University',
  'Murdoch University',
  'New Zealand College of Chiropractic (NZCC)',
  'Queensland University of Technology',
  'RMIT University',
  'University College Dublin',
  'University of Birmingham',
  'University of Leeds',
  'University of South Australia',
  'University of Sydney',
  'University of Toronto',
  'Victoria University (VU)',
  INSTITUTION_NOT_LISTED,
];

/** Field of study (student) and profession (healthcare professional). */
export const PROFESSIONS: readonly string[] = [
  'Chiropractic',
  'Dental',
  'Medical',
  'Nursing',
  'Occupational Therapy',
  'Optometry',
  'Physiotherapy',
  'Podiatry',
  'Radiography / Medical Imaging',
  'Sonography',
];

export const EDUCATOR_ROLES: readonly string[] = [
  'Lecturer',
  'Clinical Educator',
  'Tutor',
  'Academic',
  'Other',
];

export const STUDY_YEARS: readonly string[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  'Postgraduate',
  'Other',
];

export const EXPERIENCE_RANGES: readonly string[] = [
  '0–1 years',
  '1–5 years',
  '6–10 years',
  '11–20 years',
  '20+ years',
];

/** Focus regions a student can choose: the same list as case regions. */
export const BODY_REGIONS: readonly string[] = CASE_REGIONS;
