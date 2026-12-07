import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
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
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import { REPORT_DOMAINS } from '../../content/content.constants';

export const COACH_REQUEST_KINDS = [
  'stage',
  'terminology',
  'check',
  'reply',
] as const;
export type CoachRequestKind = (typeof COACH_REQUEST_KINDS)[number];

const COACH_KINDS = [
  'question',
  'hint',
  'explain',
  'resource',
  'terminology',
  'check',
  'refusal',
  'answer',
  'done',
] as const;

/** X1 request — one coaching step for one report section. */
export class CoachRequestDto {
  /** @example elbow-001 */
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'This case could not be found.',
  })
  @MaxLength(80)
  caseId!: string;

  @ApiProperty({ enum: REPORT_DOMAINS })
  @IsIn(REPORT_DOMAINS, { message: 'Choose a valid report section.' })
  domain!: (typeof REPORT_DOMAINS)[number];

  /**
   * `stage`: next step of the help ladder (question → hint → explanation → reading).
   * `terminology`: accepted terms for the section. `check`: feedback on what the student wrote.
   * `reply`: answer a free-text question.
   */
  @ApiProperty({ enum: COACH_REQUEST_KINDS })
  @IsIn(COACH_REQUEST_KINDS)
  kind!: CoachRequestKind;

  /** For `stage`: how many ladder steps were already shown (0–4). */
  @ApiPropertyOptional({ minimum: 0, maximum: 4 })
  @ValidateIf((o: CoachRequestDto) => o.kind === 'stage')
  @IsInt({ message: 'Help stage must be a whole number.' })
  @Min(0)
  @Max(4)
  stage?: number;

  /** For `reply`: the student's question. */
  @ValidateIf((o: CoachRequestDto) => o.kind === 'reply')
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Type a question for the coach.' })
  @MaxLength(240, { message: 'Keep your question under 240 characters.' })
  question?: string;

  /** The section text written so far (used by `check`, and as context for `reply`). */
  @IsOptional()
  @IsString()
  @MaxLength(700)
  sectionText?: string;
}

class CoachLinkView {
  /** @example Assessing technical adequacy */
  label!: string;
  /** Frontend path. @example /knowledge-base/technical-adequacy */
  href!: string;
}

/** `CoachMessage` (frontend `lib/coach.ts`). */
export class CoachMessageView {
  /** @example coach-mi4k2x-a1b2c3 */
  id!: string;
  @ApiProperty({ enum: ['coach'] })
  role!: 'coach';
  @ApiProperty({ enum: REPORT_DOMAINS })
  domain!: string;
  @ApiProperty({ enum: COACH_KINDS })
  kind!: string;
  /** @example Hint · Alignment */
  title?: string;
  text!: string;
  bullets?: string[];
  @ApiPropertyOptional({ type: [CoachLinkView] })
  links?: CoachLinkView[];
  /** `ai` when written by the AI coach, `guide` for built-in guidance. */
  @ApiProperty({ enum: ['ai', 'guide'] })
  source!: 'ai' | 'guide';
}
