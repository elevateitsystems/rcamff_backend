import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, PlanId, UserStatus } from '@prisma/client';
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

const PUBLIC_ROLES = ['student', 'educator', 'admin'] as const;
export const FACULTY_ROLES = ['educator', 'admin'] as const;

/** `UserRecord` as the admin Members page shows it. */
export class MemberView {
  /** @example fac-samantha-reyes */
  id!: string;
  /** @example Dr. Samantha Reyes */
  name!: string;
  /** @example s.reyes@writexrayreports.com */
  email!: string;
  @ApiProperty({ enum: PUBLIC_ROLES })
  role!: (typeof PUBLIC_ROLES)[number];
  @ApiPropertyOptional({ enum: AccountType })
  accountType?: AccountType;
  @ApiProperty({ enum: PlanId })
  plan!: PlanId;
  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;
  joinedAt!: string;
  lastActiveAt?: string;
  /** Post-nominals. @example BMedSc (Hons), DACBR */
  credentials?: string;
  @ApiPropertyOptional({ enum: DESIGNATIONS })
  designation?: string;
  founding?: boolean;
  /** False for faculty records that have never set a password (cannot sign in). */
  canSignIn!: boolean;
}

export class MemberListResponse {
  @ApiProperty({ type: [MemberView] }) members!: MemberView[];
}

export class MemberListQuery {
  /** Name or email contains. */
  @IsOptional() @Trim() @IsString() @MaxLength(120) q?: string;

  @ApiPropertyOptional({ enum: PUBLIC_ROLES })
  @IsOptional()
  @IsIn(PUBLIC_ROLES)
  role?: (typeof PUBLIC_ROLES)[number];

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsIn(Object.values(UserStatus))
  status?: UserStatus;

  @ApiPropertyOptional({ enum: DESIGNATIONS })
  @IsOptional()
  @IsIn(DESIGNATIONS)
  designation?: string;
}

/** UM2 — add a faculty member (educator) or an admin. */
export class CreateMemberDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(120)
  name!: string;

  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  /** Only a super admin can add admins. Admins get an email to set their password. */
  @ApiProperty({ enum: FACULTY_ROLES })
  @IsIn(FACULTY_ROLES, { message: 'Role must be educator or admin.' })
  role!: (typeof FACULTY_ROLES)[number];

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

/** UM3 — credentials, designation, founding (+ name/email for faculty records without a login). */
export class UpdateMemberDto {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  credentials?: string;

  /** `null` removes the designation. */
  @ApiPropertyOptional({ enum: DESIGNATIONS, nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(DESIGNATIONS, { message: 'Choose a valid designation.' })
  designation?: string | null;

  @IsOptional()
  @IsBoolean()
  founding?: boolean;
}

/** UM4. */
export class MemberStatusDto {
  @ApiProperty({ enum: UserStatus })
  @IsIn(Object.values(UserStatus), {
    message: 'Status must be active or suspended.',
  })
  status!: UserStatus;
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

/** UM5. */
export class MemberCreditsResponse {
  @ApiProperty({ type: [CreditedCase] }) cases!: CreditedCase[];
}

class FacultyOption {
  id!: string;
  name!: string;
  credentials!: string;
  @ApiProperty({ enum: DESIGNATIONS, nullable: true })
  designation!: string | null;
  founding!: boolean;
}

/** UM6 — contributor / reviewer picker. */
export class FacultyListResponse {
  @ApiProperty({ type: [FacultyOption] }) members!: FacultyOption[];
}
