import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttemptStatus, ReportMode } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
  IsDefined,
} from 'class-validator';
import { ReportSectionsDto } from '../../content/dto/case.dto';
import { ExaminerBalance } from '../../billing/dto/billing.dto';

const REQUIRED = 'This part is required.';

const CASE_ID = /^[a-z0-9-]{1,80}$/;
const CASE_ID_MSG = 'This case could not be found.';

export const EXAM_TEXT_LIMIT = 4000;
export const EXAM_IMPRESSION_LIMIT = 600;

// ───────────── Drafts ─────────────

export class CreateDraftDto {
  /** @example elbow-001 */
  @IsString()
  @Matches(CASE_ID, { message: CASE_ID_MSG })
  caseId!: string;

  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ReportSectionsDto)
  sections!: ReportSectionsDto;
}

export class UpdateDraftDto {
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ReportSectionsDto)
  sections!: ReportSectionsDto;
}

export class DraftView {
  id!: string;
  /** @example elbow-001 */
  caseId!: string;
  @ApiProperty({ enum: ['coach'] })
  mode!: 'coach';
  sections!: ReportSectionsDto;
  createdAt!: string;
  updatedAt!: string;
}

export class DraftListResponse {
  @ApiProperty({ type: [DraftView] }) drafts!: DraftView[];
}

// ───────────── Feedback / reports ─────────────

export class DomainResultView {
  @ApiProperty({
    enum: [
      'adequacy',
      'alignment',
      'bones',
      'cartilage',
      'softTissues',
      'impression',
    ],
  })
  key!: string;
  title!: string;
  /** Rubric points awarded. */
  score!: number;
  /** Rubric points available. */
  max!: number;
  percent!: number;
  @ApiProperty({
    enum: ['Excellent', 'Very good', 'Good', 'Developing', 'Not addressed'],
  })
  rating!: string;
  comment!: string;
  covered!: string[];
  missed!: string[];
  didWell!: string[];
  improve!: string[];
  suggestion!: string;
  nextStep!: string;
  /** Knowledge Base slug. */
  article!: string;
  /** The regional reporting checklist for this section. Advice only, never scored. Missing on reports marked before 28 Dec 2026. */
  checklist?: string[];
}

export class WhyItMattersView {
  missedFinding!: string;
  clinicalImpact!: string;
  remediationTip!: string;
}

/** `FeedbackResult` — rendered as-is by the feedback page. */
export class FeedbackView {
  /** @example ai-rubric-v2 */
  engine!: string;
  /** 0–100. @example 72 */
  score!: number;
  @ApiProperty({ enum: ['HD', 'D', 'C', 'P', 'N'] })
  grade!: string;
  /** @example Credit */
  gradeLabel!: string;
  summary!: string;
  wordCount!: number;
  @ApiProperty({ type: [DomainResultView] })
  domains!: DomainResultView[];
  termsUsed!: string[];
  termsMissed!: string[];
  discouraged!: string[];
  strengths!: string[];
  improvements!: string[];
  /** Up to 3 KB slugs. */
  recommendedArticles!: string[];
  @ApiProperty({ type: WhyItMattersView, nullable: true })
  whyItMatters!: WhyItMattersView | null;
}

export class GoldStandardView {
  sections!: ReportSectionsDto;
  author!: string;
}

/** `ReportRecord` — immutable once submitted. */
export class ReportView {
  id!: string;
  caseId!: string;
  /** Snapshot at submission. @example WXR-ELB-001 */
  caseCode!: string;
  caseTitle!: string;
  region!: string;
  @ApiProperty({ enum: ReportMode })
  mode!: ReportMode;
  /** Coach Mode sections. */
  @ApiProperty({ type: ReportSectionsDto, nullable: true })
  sections!: ReportSectionsDto | null;
  /** Examiner REPORT field. */
  text!: string | null;
  /** Examiner CLINICAL IMPRESSION field. */
  impression!: string | null;
  attemptId!: string | null;
  startedAt!: string | null;
  submittedAt!: string;
  timedOut!: boolean;
  feedback!: FeedbackView;
  /** On POST /me/reports/coach and GET /me/reports/{id} (owner). */
  @ApiPropertyOptional({ type: GoldStandardView })
  goldStandard?: GoldStandardView;
}

export class ReportListResponse {
  @ApiProperty({ type: [ReportView] }) reports!: ReportView[];
}

export class SubmitCoachReportDto {
  @IsString()
  @Matches(CASE_ID, { message: CASE_ID_MSG })
  caseId!: string;

  /** The draft being submitted. Also makes the submit idempotent (a repeat returns the same report). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  draftId?: string;

  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ReportSectionsDto)
  sections!: ReportSectionsDto;
}

// ───────────── Exam attempts ─────────────

export class AttemptView {
  id!: string;
  caseId!: string;
  @ApiProperty({ enum: AttemptStatus })
  status!: AttemptStatus;
  startedAt!: string;
  /** @example 900 */
  durationSeconds!: number;
  text!: string;
  impression!: string;
  reportId!: string | null;
  submittedAt!: string | null;
  timedOut!: boolean;
}

export class AttemptResponse {
  attempt!: AttemptView;
  /** Countdown source of truth (server clock). */
  secondsLeft!: number;
  serverNow!: string;
  @ApiPropertyOptional({ type: ExaminerBalance })
  examiner?: ExaminerBalance;
}

export class StartAttemptResponse extends AttemptResponse {
  /** False when an active attempt for this case was resumed (no token used). */
  charged!: boolean;
}

export class AttemptListItem extends AttemptView {
  /** @example WXR-KNE-002 */
  caseCode!: string;
  secondsLeft!: number;
}

export class AttemptListResponse {
  @ApiProperty({ type: [AttemptListItem] }) attempts!: AttemptListItem[];
  serverNow!: string;
}

export class StartAttemptDto {
  /** @example knee-002 */
  @IsString()
  @Matches(CASE_ID, { message: CASE_ID_MSG })
  caseId!: string;
}

export class SaveAttemptDto {
  @IsString()
  @MaxLength(EXAM_TEXT_LIMIT, {
    message: `Your report can be at most ${EXAM_TEXT_LIMIT} characters.`,
  })
  text!: string;
  @IsString()
  @MaxLength(EXAM_IMPRESSION_LIMIT, {
    message: `Your impression can be at most ${EXAM_IMPRESSION_LIMIT} characters.`,
  })
  impression!: string;
}

export class SubmitAttemptDto extends SaveAttemptDto {
  /** True when the client's timer ran out (the impression may then be empty). */
  @IsOptional()
  @IsBoolean()
  timedOut: boolean = false;
}

export class SubmitAttemptResponse {
  report!: ReportView;
  attempt!: AttemptView;
}

export class AttemptListQuery {
  @ApiPropertyOptional({ enum: AttemptStatus })
  @IsOptional()
  @IsIn(Object.values(AttemptStatus))
  status?: AttemptStatus;
}

// ───────────── Progress ─────────────

export class DomainAverageView {
  key!: string;
  title!: string;
  average!: number;
}
export class TimelinePoint {
  date!: string;
  score!: number;
  @ApiProperty({ enum: ReportMode }) mode!: ReportMode;
}
export class RegionStat {
  region!: string;
  average!: number;
  count!: number;
}

/** `ProgressSummary` (BUSINESS_LOGIC §10), plus the recommended next case. */
export class ProgressResponse {
  totalReports!: number;
  averageScore!: number | null;
  bestScore!: number | null;
  latestScore!: number | null;
  /** Average of the last 3 scores minus the 3 before. */
  trend!: number | null;
  streakDays!: number;
  casesCompleted!: number;
  coachReports!: number;
  examReports!: number;
  examAverage!: number | null;
  @ApiProperty({ type: [TimelinePoint] }) timeline!: TimelinePoint[];
  @ApiProperty({ type: [DomainAverageView] }) domains!: DomainAverageView[];
  @ApiProperty({ type: [DomainAverageView] }) strengths!: DomainAverageView[];
  @ApiProperty({ type: [DomainAverageView] }) weaknesses!: DomainAverageView[];
  @ApiProperty({ type: [RegionStat] }) regions!: RegionStat[];
  hasSample!: boolean;
  /** Next case to practise (weakest region first, openable cases preferred). */
  recommendedCaseId!: string | null;
}
