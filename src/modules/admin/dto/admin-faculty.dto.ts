import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { NormalizeEmail, Trim } from '../../../common/validation/transforms';
import { DESIGNATIONS } from '../../content/content.constants';

/** A faculty member credited on cases (not a user account). */
export class FacultyView {
  /** @example fac-samantha-reyes */
  id!: string;
  /** @example Dr. Samantha Reyes */
  name!: string;
  /** Contact only; never shown publicly. */
  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
  /** Post-nominals. @example BMedSc (Hons), DACBR */
  credentials!: string;
  @ApiProperty({ enum: DESIGNATIONS, nullable: true })
  designation!: string | null;
  /** Founding Faculty (only with a designation). */
  founding!: boolean;
  /** Inactive members are hidden from the contributor/reviewer picker. */
  active!: boolean;
  /** Cases credited as contributor or reviewer. */
  caseCount!: number;
  createdAt!: string;
}

export class FacultyListResponse {
  @ApiProperty({ type: [FacultyView] }) faculty!: FacultyView[];
}

export class FacultyListQuery {
  /** Name, email or post-nominals contains. */
  @IsOptional() @Trim() @IsString() @MaxLength(120) q?: string;

  @ApiPropertyOptional({ enum: DESIGNATIONS })
  @IsOptional()
  @IsIn(DESIGNATIONS)
  designation?: string;

  /** `active` gives the contributor/reviewer picker list. */
  @ApiPropertyOptional({ enum: ['active', 'inactive'] })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

/** Add a faculty member. */
export class CreateFacultyDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(120)
  name!: string;

  /** Optional contact email (unique). */
  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string | null;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  credentials?: string;

  @ApiPropertyOptional({ enum: DESIGNATIONS, nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(DESIGNATIONS, { message: 'Choose a valid designation.' })
  designation?: string | null;

  /** Forced to false without a designation. */
  @IsOptional()
  @IsBoolean()
  founding?: boolean;
}

/** Update any field; `designation: null` removes it (and founding). */
export class UpdateFacultyDto {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string | null;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  credentials?: string;

  @ApiPropertyOptional({ enum: DESIGNATIONS, nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(DESIGNATIONS, { message: 'Choose a valid designation.' })
  designation?: string | null;

  @IsOptional()
  @IsBoolean()
  founding?: boolean;

  /** Inactive members stay credited on their cases but leave the picker. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

class CreditedCase {
  id!: string;
  code!: string;
  title!: string;
  @ApiProperty({ enum: ['contributor', 'reviewer'] })
  as!: 'contributor' | 'reviewer';
  @ApiProperty({ enum: ['published', 'draft'] })
  status!: string;
}

/** Cases a faculty member is credited on. */
export class FacultyCreditsResponse {
  @ApiProperty({ type: [CreditedCase] }) cases!: CreditedCase[];
}
