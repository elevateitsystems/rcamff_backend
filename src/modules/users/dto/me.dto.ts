import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportMode } from '@prisma/client';
import {
  ArrayMaxSize,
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
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import { BODY_REGIONS } from '../../auth/profile-options';

/** U1 — partial profile update. Email, role, account type and plan are not editable here. */
export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your name.' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  profession?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  institution?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  studyYear?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  experience?: string;
}

/** U2/U3 — the full settings object (PUT replaces it). */
export class UserSettingsDto {
  @ApiProperty({ enum: ReportMode })
  @IsIn(Object.values(ReportMode), {
    message: 'Default mode must be coach or exam.',
  })
  defaultMode!: ReportMode;

  @ApiProperty() @IsBoolean() coachGuidance!: boolean;

  @ApiProperty({ minimum: 1, maximum: 3 })
  @IsInt({ message: 'Daily goal must be 1, 2 or 3.' })
  @Min(1, { message: 'Daily goal must be 1, 2 or 3.' })
  @Max(3, { message: 'Daily goal must be 1, 2 or 3.' })
  dailyGoal!: number;

  @ApiProperty() @IsBoolean() practiceReminders!: boolean;
  @ApiProperty() @IsBoolean() feedbackReady!: boolean;
  @ApiProperty() @IsBoolean() newCases!: boolean;
  @ApiProperty() @IsBoolean() weeklySummary!: boolean;
  @ApiProperty() @IsBoolean() reducedMotion!: boolean;

  @ApiProperty({ example: 'Prepare for exams / OSCEs' })
  @Trim()
  @IsString()
  @MaxLength(120)
  studyGoal!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  learningObjectives!: string[];

  @ApiProperty({ type: [String], example: ['Elbow', 'Wrist'] })
  @IsArray()
  @ArrayUnique()
  @IsIn(BODY_REGIONS, {
    each: true,
    message: `Focus regions must be from: ${BODY_REGIONS.join(', ')}.`,
  })
  focusRegions!: string[];

  @ApiProperty({ example: '2027-03-01', description: 'YYYY-MM-DD or ""' })
  @IsString()
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, {
    message: 'Exam date must be a valid date.',
  })
  examDate!: string;
}
