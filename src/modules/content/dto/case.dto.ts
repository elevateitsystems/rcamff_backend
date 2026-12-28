import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { ContentStatus, ReportMode } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
  IsDefined,
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import {
  CASE_ACCESS,
  CASE_REGIONS,
  DESIGNATIONS,
  DIFFICULTIES,
  GENDERS,
  REPORT_DOMAINS,
  SECTION_LIMITS,
  SLUG_PATTERN,
  TARGET_PROFESSIONS,
} from '../content.constants';

const REQUIRED = 'This part is required.';

/** Image URL from an upload (MinIO URL) or a path served by the frontend (`/assets/…`). */
export const MEDIA_URL = /^(https?:\/\/|\/(?!\/))[^<>"'\r\n\\]*$/;
const MEDIA_MSG =
  'Use an uploaded file URL or a site path (data: URLs are not accepted).';

/** Optional image/file reference: empty string allowed, otherwise an upload URL or site path. */
export const OptionalMedia = () => (target: object, key: string) =>
  [
    ValidateIf(
      (_: unknown, v: unknown) => v !== undefined && v !== null && v !== '',
    ),
    IsString(),
    MaxLength(500),
    Matches(MEDIA_URL, { message: MEDIA_MSG }),
  ].forEach((d) => d(target, key));

const text = (max: number) => [IsString(), MaxLength(max)];
const apply =
  (...decorators: PropertyDecorator[]) =>
  (target: object, key: string) =>
    decorators.forEach((d) => d(target, key));

export class CaseViewDto {
  /** @example AP */
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label!: string;

  /** Uploaded image URL; when absent the viewer shows a labelled placeholder. */
  @OptionalMedia()
  image?: string;
}

export class PatientDto {
  /** @example 27 */
  @IsInt()
  @Min(0)
  @Max(120)
  age!: number;

  @ApiProperty({ enum: GENDERS })
  @IsIn(GENDERS)
  gender!: (typeof GENDERS)[number];

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Clinical history is required.' })
  @MaxLength(3000)
  clinicalHistory!: string;

  @IsOptional()
  @Trim()
  @apply(...text(1000))
  indication: string = '';

  @IsOptional()
  @Trim()
  @apply(...text(200))
  referrer: string = '';
}

/** The six AABCS + Clinical Impression sections. */
export class ReportSectionsDto {
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.adequacy)
  adequacy?: string;
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.alignment)
  alignment?: string;
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.bones)
  bones?: string;
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.cartilage)
  cartilage?: string;
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.softTissues)
  softTissues?: string;
  @IsOptional()
  @IsString()
  @MaxLength(SECTION_LIMITS.impression)
  impression?: string;
}

export class GoldStandardSectionsDto {
  @IsOptional() @apply(...text(3000)) adequacy: string = '';
  @IsOptional() @apply(...text(3000)) alignment: string = '';
  @IsOptional() @apply(...text(3000)) bones: string = '';
  @IsOptional() @apply(...text(3000)) cartilage: string = '';
  @IsOptional() @apply(...text(3000)) softTissues: string = '';
  @IsString()
  @IsNotEmpty({ message: 'The Gold Standard impression is required.' })
  @MaxLength(3000)
  impression!: string;
}

export class GoldStandardDto {
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => GoldStandardSectionsDto)
  sections!: GoldStandardSectionsDto;

  @IsOptional()
  @Trim()
  @apply(...text(300))
  author: string = '';
}

export class DomainRubricDto {
  @IsInt()
  @Min(0)
  @Max(100)
  maxPoints!: number;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  keyPoints!: string[];
}

export class RubricDto {
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  adequacy!: DomainRubricDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  alignment!: DomainRubricDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  bones!: DomainRubricDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  cartilage!: DomainRubricDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  softTissues!: DomainRubricDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => DomainRubricDto)
  impression!: DomainRubricDto;
}

const hints = () =>
  apply(
    IsOptional(),
    IsArray(),
    ArrayMaxSize(10),
    IsString({ each: true }),
    MaxLength(500, { each: true }),
  );

/** Progressive Coach Mode prompts per section. They direct attention but never state the finding. */
export class CoachHintsDto {
  @hints() adequacy: string[] = [];
  @hints() alignment: string[] = [];
  @hints() bones: string[] = [];
  @hints() cartilage: string[] = [];
  @hints() softTissues: string[] = [];
  @hints() impression: string[] = [];
}

export class WhyItMattersDto {
  @IsOptional() @apply(...text(1000)) missedFinding: string = '';
  @IsOptional() @apply(...text(1000)) clinicalImpact: string = '';
  @IsOptional() @apply(...text(1000)) remediationTip: string = '';
}

const stringList = (maxItems: number, maxLen: number) =>
  apply(
    IsOptional(),
    IsArray(),
    ArrayMaxSize(maxItems),
    IsString({ each: true }),
    MaxLength(maxLen, { each: true }),
  );

/** Full case as edited by admins (M3/M4 body). */
export class CaseInputDto {
  /** URL id. Generated from the title when omitted on create; cannot change on update. @example elbow-001 */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, {
    message: 'Use lowercase letters, numbers and dashes.',
  })
  id?: string;

  /** Human case code, unique. @example WXR-ELB-001 */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Case code is required.' })
  @MaxLength(30)
  code!: string;

  /** Must not reveal the diagnosis. */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Title is required.' })
  @MaxLength(200)
  title!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Subtitle is required.' })
  @MaxLength(200)
  subtitle!: string;

  @ApiProperty({ enum: CASE_REGIONS })
  @IsIn(CASE_REGIONS)
  region!: string;

  @ApiPropertyOptional({ enum: ['X-Ray'], default: 'X-Ray' })
  @IsOptional()
  @IsIn(['X-Ray'])
  modality: string = 'X-Ray';

  @IsOptional()
  @Trim()
  @apply(...text(300))
  examination: string = '';

  /** The diagnosis — admin only, never sent to students. */
  @IsOptional()
  @Trim()
  @apply(...text(300))
  pathology: string = '';

  @ApiProperty({ enum: DIFFICULTIES })
  @IsIn(DIFFICULTIES)
  difficulty!: string;

  /** Ignored on input: derived from the number of views (`series` when more than one). */
  @ApiPropertyOptional({ enum: ['single', 'series'], readOnly: true })
  @IsOptional()
  @IsIn(['single', 'series'])
  caseType?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one view.' })
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => CaseViewDto)
  views!: CaseViewDto[];

  @ApiProperty({ enum: CASE_ACCESS })
  @IsIn(CASE_ACCESS)
  access!: string;

  @ApiProperty({ type: String, enum: ReportMode, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(Object.values(ReportMode), { each: true })
  modes!: ReportMode[];

  /** Examiner timer. @example 15 */
  @IsInt()
  @Min(1)
  @Max(180)
  examMinutes!: number;

  /** @example 12 */
  @IsInt()
  @Min(1)
  @Max(180)
  averageCompletionMinutes!: number;

  @ApiProperty({ enum: TARGET_PROFESSIONS, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(TARGET_PROFESSIONS, { each: true })
  targetProfessions!: string[];

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Presenting question is required.' })
  @MaxLength(1000)
  presentingQuestion!: string;

  @IsOptional()
  @Trim()
  @apply(...text(2000))
  reportingTask: string = '';

  @stringList(20, 300)
  learningObjectives: string[] = [];

  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => PatientDto)
  patient!: PatientDto;

  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => GoldStandardDto)
  goldStandard!: GoldStandardDto;

  /** Marking rubric — admin only. maxPoints must total 100. */
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => RubricDto)
  rubric!: RubricDto;

  /** Marking input — admin only. */
  @stringList(100, 120)
  acceptedTerminology: string[] = [];

  @IsOptional()
  @ValidateNested()
  @Type(() => CoachHintsDto)
  coachHints: CoachHintsDto = new CoachHintsDto();

  /** Knowledge Base article slugs. */
  @stringList(20, 80)
  relatedArticles: string[] = [];

  @IsOptional()
  @ValidateNested()
  @Type(() => WhyItMattersDto)
  whyItMatters: WhyItMattersDto = new WhyItMattersDto();

  @IsOptional()
  @IsBoolean()
  featured: boolean = false;

  /** Faculty id of the Gold Standard contributor (must differ from the reviewer). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  contributorId?: string | null;

  /** Faculty id of the independent clinical reviewer. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  reviewerId?: string | null;

  @ApiPropertyOptional({ enum: ContentStatus, default: 'published' })
  @IsOptional()
  @IsIn(Object.values(ContentStatus))
  status?: ContentStatus;
}

/** Public attribution for a faculty member (no email, plan or status). */
export class AttributionDto {
  /** @example fac-samantha-reyes */
  id!: string;
  /** @example Dr. Samantha Reyes */
  name!: string;
  /** Post-nominals. @example BMedSc (Hons), DACBR */
  credentials!: string;
  @ApiProperty({ enum: DESIGNATIONS, nullable: true })
  designation!: string | null;
  founding!: boolean;
}

/** Full case for admins (M1/M2). */
export class AdminCaseDto extends CaseInputDto {
  declare id: string;
  declare caseType: string;
  declare status: ContentStatus;
  createdAt!: Date;
  updatedAt!: Date;
}

/** One of the six report sections, with the heading and texts for a body region. */
export class ReportSectionDto {
  /** Fixed key used in `sections`, drafts, reports and feedback. */
  @ApiProperty({ enum: REPORT_DOMAINS })
  key!: string;
  /** Badge letter(s). @example C */
  letter!: string;
  /** Heading to show. Differs by region. @example Cardiomediastinum */
  title!: string;
  prompt!: string;
  placeholder!: string;
  /** Maximum characters. @example 600 */
  limit!: number;
}

export class RegionDto {
  /** Value used in cases, filters and focus regions. @example Tibia & Fibula */
  region!: string;
  /** @example Lower Limb */
  category!: string;
  /** Matching Reporting Toolkit resource. @example tibia-and-fibula-reporting-checklist */
  toolkitId!: string;
  @ApiProperty({ type: [ReportSectionDto] })
  sections!: ReportSectionDto[];
}
export class RegionListResponse {
  @ApiProperty({ type: [RegionDto] })
  regions!: RegionDto[];
}

/**
 * Student-safe case (C1/C2): hidden fields (`pathology`, `goldStandard`, `rubric`,
 * `acceptedTerminology`, `whyItMatters`) are never included.
 */
export class StudentCaseDto extends OmitType(AdminCaseDto, [
  'pathology',
  'goldStandard',
  'rubric',
  'acceptedTerminology',
  'whyItMatters',
  'coachHints',
  'status',
  'createdAt',
  'updatedAt',
] as const) {
  /** The six report sections with this region's headings, in order. Draw the report form from this. */
  @ApiProperty({ type: [ReportSectionDto] })
  reportSections!: ReportSectionDto[];

  /** Only for cases the user can open in Coach Mode. */
  @ApiPropertyOptional({ type: CoachHintsDto })
  coachHints?: CoachHintsDto;

  @ApiProperty({ type: AttributionDto, nullable: true })
  contributor!: AttributionDto | null;

  @ApiProperty({ type: AttributionDto, nullable: true })
  reviewer!: AttributionDto | null;

  /** Premium case and the user has no active pass. Previewing is still allowed. */
  locked!: boolean;
}

export class CaseListResponse {
  @ApiProperty({ type: [StudentCaseDto] })
  cases!: StudentCaseDto[];
}

export class GoldStandardResponse {
  sections!: GoldStandardSectionsDto;
  author!: string;
}
