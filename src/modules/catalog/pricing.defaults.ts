import type { PlanId } from '@prisma/client';

/** Shipped defaults (frontend `lib/plans.ts`). Used by the seed and "restore defaults". */
export const DEFAULT_PLANS: Record<
  PlanId,
  {
    name: string;
    priceAud: number;
    durationDays: number | null;
    examinerAttempts: number;
    fullLibrary: boolean;
    summary: string;
    features: string[];
  }
> = {
  free: {
    name: 'Free Access',
    priceAud: 0,
    durationDays: null,
    examinerAttempts: 0,
    fullLibrary: false,
    summary:
      'Two complete cases — Elbow and Knee — with the full reporting and feedback workflow.',
    features: [
      'Elbow case (WXR-ELB-001)',
      'Knee case (WXR-KNE-002)',
      'Full Coach Mode reporting workflow',
      'Structured feedback & marking breakdown',
      'Gold Standard comparison',
      'Free Reporting Toolkit, Glossary & Knowledge Base',
    ],
  },
  semester: {
    name: 'Semester Pass',
    priceAud: 99,
    durationDays: 120,
    examinerAttempts: 3,
    fullLibrary: true,
    summary:
      'Unlimited Coach Mode across the full case library and 3 Examiner attempts.',
    features: [
      'Unlimited Coach Mode',
      'Full radiographic case library',
      'Basic + Series cases',
      'Full educational feedback',
      'Gold Standard comparison',
      'Rubric breakdown',
      'Progress Dashboard',
      'Learning Intelligence + Weakness Tracking',
      'Reporting Toolkit',
      'Full Glossary',
      'Full Knowledge Base',
      'Complete report history',
    ],
  },
  annual: {
    name: 'Professional Annual',
    priceAud: 149,
    durationDays: 365,
    examinerAttempts: 5,
    fullLibrary: true,
    summary: 'Unlimited Coach Mode for a year and 5 Examiner attempts.',
    features: [
      'Unlimited Coach Mode for 365 days',
      'Full radiographic case library',
      'Basic + Series cases',
      'Full educational feedback',
      'Gold Standard comparison',
      'Rubric breakdown',
      'Progress Dashboard',
      'Learning Intelligence + Weakness Tracking',
      'Reporting Toolkit',
      'Full Glossary',
      'Full Knowledge Base',
      'Complete report history',
      'Access to new standard cases and resources',
    ],
  },
};

export const PRODUCT_IDS = [
  'topup-1',
  'topup-3',
  'topup-5',
  'exam-elite',
] as const;
export type ProductId = (typeof PRODUCT_IDS)[number];

export const DEFAULT_PRODUCTS: Record<
  ProductId,
  { name: string; priceAud: number; tokens: number; description: string }
> = {
  'topup-1': {
    name: 'Examiner Top-Up · 1 attempt',
    priceAud: 29,
    tokens: 1,
    description: 'One additional Examiner attempt.',
  },
  'topup-3': {
    name: 'Examiner Top-Up · 3 attempts',
    priceAud: 79,
    tokens: 3,
    description: 'Three additional Examiner attempts.',
  },
  'topup-5': {
    name: 'Examiner Top-Up · 5 attempts',
    priceAud: 119,
    tokens: 5,
    description: 'Five additional Examiner attempts.',
  },
  'exam-elite': {
    name: 'Exam Elite™',
    priceAud: 499,
    tokens: 50,
    description:
      '50 non-expiring Examiner/OSCE attempts with advanced exam features.',
  },
};

/** Study Buddy rewards (BUSINESS_LOGIC §8). */
export const REFERRER_REWARD = 3;
export const NEW_STUDENT_REWARD = 2;
