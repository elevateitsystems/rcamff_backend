import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
  IsDefined,
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';

const REQUIRED = 'This part is required.';

const price = () => (target: object, key: string) => {
  IsNumber(
    { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false },
    { message: 'Enter a price in dollars (up to 2 decimals).' },
  )(target, key);
  Min(0, { message: 'Price cannot be negative.' })(target, key);
  Max(100_000)(target, key);
};

export class PlanConfigDto {
  /** @example Semester Pass */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Plan name is required.' })
  @MaxLength(80)
  name!: string;

  /** AUD. The free plan is always 0. @example 99 */
  @price()
  priceAud!: number;

  /** Pass length; null for the free plan, at least 1 for paid plans. @example 120 */
  @ApiProperty({ type: Number, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1, { message: 'Duration must be at least 1 day.' })
  @Max(3650)
  durationDays!: number | null;

  /** Examiner attempts included with each purchase. @example 3 */
  @IsInt()
  @Min(0)
  @Max(1000)
  examinerAttempts!: number;

  @Trim()
  @IsString()
  @MaxLength(500)
  summary!: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  features!: string[];
}

export class ProductConfigDto {
  /** @example Examiner Top-Up · 3 attempts */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Product name is required.' })
  @MaxLength(80)
  name!: string;

  /** AUD. @example 79 */
  @price()
  priceAud!: number;

  /** Examiner attempts granted. @example 3 */
  @IsInt()
  @Min(1, { message: 'Tokens must be at least 1.' })
  @Max(1000)
  tokens!: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  description?: string;
}

export class PlansConfigDto {
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => PlanConfigDto)
  free!: PlanConfigDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => PlanConfigDto)
  semester!: PlanConfigDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => PlanConfigDto)
  annual!: PlanConfigDto;
}

export class ProductsConfigDto {
  @ApiProperty({ name: 'topup-1', type: ProductConfigDto })
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ProductConfigDto)
  'topup-1'!: ProductConfigDto;

  @ApiProperty({ name: 'topup-3', type: ProductConfigDto })
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ProductConfigDto)
  'topup-3'!: ProductConfigDto;

  @ApiProperty({ name: 'topup-5', type: ProductConfigDto })
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ProductConfigDto)
  'topup-5'!: ProductConfigDto;

  @ApiProperty({ name: 'exam-elite', type: ProductConfigDto })
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ProductConfigDto)
  'exam-elite'!: ProductConfigDto;
}

/** PR1 response / PR2 body (`PricingConfig`). */
export class PricingConfigDto {
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => PlansConfigDto)
  plans!: PlansConfigDto;
  @IsDefined({ message: REQUIRED })
  @ValidateNested()
  @Type(() => ProductsConfigDto)
  products!: ProductsConfigDto;

  /** Read-only: last change. */
  @ApiPropertyOptional({ readOnly: true })
  @IsOptional()
  updatedAt?: string;
}
