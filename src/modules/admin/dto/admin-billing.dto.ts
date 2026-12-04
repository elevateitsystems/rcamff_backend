import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentStatus } from '@prisma/client';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  NotEquals,
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import { PaymentView, TokenGrantView } from '../../billing/dto/billing.dto';

export class AdminPaymentsQuery {
  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsIn(Object.values(PaymentStatus))
  status?: PaymentStatus;

  /** Receipt number (WXR-000123), member email or name contains. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  q?: string;
}

class PaymentMember {
  id!: string;
  name!: string;
  email!: string;
}

export class AdminPaymentView extends PaymentView {
  member!: PaymentMember;
  /** Examiner attempts granted by this payment. */
  tokens!: number;
}

export class AdminPaymentList {
  @ApiProperty({ type: [AdminPaymentView] }) payments!: AdminPaymentView[];
}

/** Manual Examiner-attempt adjustment (goodwill credit or correction). */
export class GrantTokensDto {
  /** Positive adds attempts, negative removes them. @example 2 */
  @IsInt()
  @NotEquals(0, { message: 'Enter a non-zero number of attempts.' })
  @Min(-100)
  @Max(100)
  amount!: number;

  /** Shown in the member's billing history. @example Goodwill credit — exam outage */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Add a short reason.' })
  @MaxLength(160)
  label!: string;
}

export class GrantTokensResponse {
  grant!: TokenGrantView;
  /** Examiner attempts left after this change. */
  remaining!: number;
}
