import { REGION_CHECKLISTS, type CaseRegion } from './region-checklists';

/** Allowed values for content fields (mirror the frontend types and admin forms). */

/** Every region with a reporting checklist, grouped by category. Listed for the UI by GET /regions. */
export const CASE_REGIONS = Object.keys(REGION_CHECKLISTS) as CaseRegion[];
export const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'] as const;
export const CASE_ACCESS = ['free', 'premium'] as const;
export const TARGET_PROFESSIONS = [
  'Radiography',
  'Chiropractic',
  'Podiatry',
  'Medical',
] as const;
export const GENDERS = ['Male', 'Female'] as const;

export const REPORT_DOMAINS = [
  'adequacy',
  'alignment',
  'bones',
  'cartilage',
  'softTissues',
  'impression',
] as const;
export type ReportDomain = (typeof REPORT_DOMAINS)[number];
/** Coach section character limits (BUSINESS_LOGIC §3). */
export const SECTION_LIMITS: Record<ReportDomain, number> = {
  adequacy: 600,
  alignment: 600,
  bones: 700,
  cartilage: 600,
  softTissues: 700,
  impression: 500,
};

export const KB_REGIONS = [
  'Spine',
  'Chest',
  'Upper Limb',
  'Lower Limb',
  'Pelvis & Hip',
  'General',
] as const;
export const KNOWLEDGE_TYPES = [
  'Concept',
  'Anatomy',
  'Reporting Skill',
  'Image Assessment',
  'Pathology',
  'Pitfall',
] as const;
export const EXAM_RELEVANCE = ['High', 'Medium', 'Low'] as const;

export const GLOSSARY_CATEGORIES = [
  'Anatomy',
  'Pathology',
  'Measurements',
  'Lines of Mensuration',
  'Reporting Terms',
  'Imaging Technique',
  'Positioning',
  'Descriptive Terminology',
] as const;
export const GLOSSARY_REGIONS = [
  'Axial',
  'Upper Limb',
  'Lower Limb',
  'Spine',
  'Pelvis',
  'Paediatric',
  'General',
] as const;

export const TOOLKIT_CATEGORIES = [
  'Axial',
  'Upper Limb',
  'Lower Limb',
  'Paediatric',
  'Special Examinations',
  'Fracture',
] as const;
export const PDF_STATUSES = ['placeholder', 'ready'] as const;

export const DESIGNATIONS = [
  'gold-standard-contributor',
  'senior-clinical-reviewer',
  'educational-advisor',
] as const;
export type Designation = (typeof DESIGNATIONS)[number];

/** Frontend `slugify`: lowercase, non-alphanumerics → "-", max 60 chars. */
export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/g, '') || 'item'
  );
}

/** Ids and slugs in URLs: lowercase letters, digits and dashes. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
