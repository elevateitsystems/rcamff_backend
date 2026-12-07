import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, PlanId, UserStatus } from '@prisma/client';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail, Trim } from '../../../common/validation/transforms';

const PUBLIC_ROLES = ['student', 'admin'] as const;

/** A user account (student or admin) as the admin Members page shows it. */
export class MemberView {
  /** @example cmx8p6lf50001t6yooni9zuey */
  id!: string;
  /** @example Rensy C */
  name!: string;
  /** @example rensy@example.edu */
  email!: string;
  /** Super admins are shown as `admin`. */
  @ApiProperty({ enum: PUBLIC_ROLES })
  role!: (typeof PUBLIC_ROLES)[number];
  /** True for the super admin (can add and suspend admins). */
  superAdmin!: boolean;
  @ApiPropertyOptional({ enum: AccountType })
  accountType?: AccountType;
  @ApiProperty({ enum: PlanId })
  plan!: PlanId;
  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;
  joinedAt!: string;
  lastActiveAt?: string;
  /** False for a new admin who has not set a password yet. */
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
}

/** UM2 — add an admin (super admin only). They get an email to set their own password. */
export class CreateAdminDto {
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
}

/** UM4. */
export class MemberStatusDto {
  @ApiProperty({ enum: UserStatus })
  @IsIn(Object.values(UserStatus), {
    message: 'Status must be active or suspended.',
  })
  status!: UserStatus;
}
