import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlanId, ReferralStatus } from '@prisma/client';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail, Trim } from '../../../common/validation/transforms';

export class ReferralView {
  id!: string;
  /** @example Jordan Lee */
  name!: string;
  /** @example jordan@example.edu */
  email!: string;
  @ApiProperty({ enum: ReferralStatus })
  status!: ReferralStatus;
  @ApiPropertyOptional({
    enum: PlanId,
    description: 'Pass the buddy bought (rewarded once)',
  })
  plan?: PlanId;
  createdAt!: string;
  joinedAt?: string;
}

export class ReferralRewards {
  /** Tokens for you when a buddy buys a pass. @example 3 */
  referrer!: number;
  /** Tokens for your buddy. @example 2 */
  newStudent!: number;
}

/** B1 — your code, rewards and invitations. */
export class ReferralsResponse {
  /** Share at sign-up. @example WXR-RENSY-7K2Q */
  code!: string;
  rewards!: ReferralRewards;
  /** Sum of your referral grants. */
  tokensEarned!: number;
  @ApiProperty({ type: [ReferralView] })
  referrals!: ReferralView[];
}

export class InviteBuddyDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: "Enter your study buddy's name." })
  @MaxLength(120)
  name!: string;

  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;
}
