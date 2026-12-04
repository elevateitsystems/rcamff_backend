import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType } from '@prisma/client';
import {
  Equals,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail, Trim } from '../../../common/validation/transforms';
import { PASSWORD_MAX, PASSWORD_MIN } from '../password.service';

const PASSWORD_MSG = `Password must be at least ${PASSWORD_MIN} characters.`;
const PASSWORD_MAX_MSG = `Password must be at most ${PASSWORD_MAX} characters.`;

export class RegisterDto {
  @ApiProperty({ example: 'Rensy C' })
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your full name.' })
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'rensy@example.edu' })
  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  @ApiProperty({ minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString()
  @Length(PASSWORD_MIN, PASSWORD_MAX, { message: PASSWORD_MSG })
  password!: string;

  @ApiProperty({ enum: AccountType })
  @IsIn(Object.values(AccountType), {
    message: 'Please select an account type.',
  })
  accountType!: AccountType;

  @ApiPropertyOptional({
    description:
      'Field of study (student), role (educator) or profession (professional)',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  profession?: string;

  @ApiPropertyOptional({
    description:
      'From the institutions list (student/educator) or free-text workplace (professional)',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  institution?: string;

  @ApiPropertyOptional({ description: 'Students only' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  studyYear?: string;

  @ApiPropertyOptional({ description: 'Years of experience (professional)' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  experience?: string;

  @ApiProperty({ example: true })
  @Equals(true, {
    message: 'Please accept the terms of use and privacy policy.',
  })
  acceptedTerms!: boolean;

  @ApiProperty({ example: true })
  @Equals(true, {
    message: 'Please confirm you understand the educational disclaimer.',
  })
  acceptedEducationalDisclaimer!: boolean;

  @ApiPropertyOptional({ example: 'WXR-RENSY-7K2Q' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(32)
  referralCode?: string;
}

export class LoginDto {
  @ApiProperty()
  @NormalizeEmail()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your email and password.' })
  @MaxLength(254, { message: 'Incorrect email or password.' })
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your email and password.' })
  @MaxLength(PASSWORD_MAX, { message: 'Incorrect email or password.' })
  password!: string;
}

export class ForgotPasswordDto {
  @ApiProperty()
  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token from the reset link' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,128}$/, {
    message: 'This reset link is invalid or has expired.',
  })
  token!: string;

  @ApiProperty({ minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString()
  @Length(PASSWORD_MIN, PASSWORD_MAX, { message: PASSWORD_MSG })
  password!: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Enter your current password.' })
  @MaxLength(PASSWORD_MAX, { message: PASSWORD_MAX_MSG })
  currentPassword!: string;

  @ApiProperty({ minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString()
  @Length(PASSWORD_MIN, PASSWORD_MAX, { message: PASSWORD_MSG })
  newPassword!: string;
}
