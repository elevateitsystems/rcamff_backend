import { ApiProperty } from '@nestjs/swagger';
import { LearningKind } from '@prisma/client';
import {
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';

export class LearningEventView {
  @ApiProperty({ enum: LearningKind })
  kind!: LearningKind;
  /** Article slug, glossary slug or toolkit id. @example technical-adequacy */
  ref!: string;
  /** @example Assessing technical adequacy */
  label!: string;
  at!: string;
}

/** U4 — saved items (newest first) and recent activity (max 30). */
export class LearningStateResponse {
  /** Article slugs. */
  savedArticles!: string[];
  /** Glossary slugs. */
  savedGlossary!: string[];
  @ApiProperty({ type: [LearningEventView] })
  activity!: LearningEventView[];
}

export class RecordLearningDto {
  @ApiProperty({ enum: LearningKind })
  @IsIn(Object.values(LearningKind))
  kind!: LearningKind;

  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z0-9-]+$/i, { message: 'This item could not be found.' })
  ref!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  label!: string;
}

export class SavedResponse {
  saved!: boolean;
}
