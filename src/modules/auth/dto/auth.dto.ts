import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, PlanId, UserStatus } from '@prisma/client';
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
import { INSTITUTIONS, PROFESSIONS, STUDY_YEARS } from '../profile-options';

const PASSWORD_MSG = `Password must be at least ${PASSWORD_MIN} characters.`;
const PASSWORD_MAX_MSG = `Password must be at most ${PASSWORD_MAX} characters.`;

/** Account types open for sign-up. Educator and healthcare professional are not available yet. */
export const SIGNUP_ACCOUNT_TYPES = ['student'] as const;

/** Student sign-up (the only self-registration available for now). */
export class RegisterDto {
  @ApiPropertyOptional({
    enum: SIGNUP_ACCOUNT_TYPES,
    default: 'student',
    description:
      'Only "student" for now. Educator and healthcare professional sign-up are not available yet.',
  })
  @IsOptional()
  @IsIn(SIGNUP_ACCOUNT_TYPES, {
    message:
      'Only student accounts can be created at the moment. Educator and healthcare professional accounts are coming soon.',
  })
  accountType?: 'student';

  @ApiProperty({ description: 'Full name', example: 'Sarah Jenkins' })
  @Trim()
  @IsString({ message: 'Please enter your full name.' })
  @IsNotEmpty({ message: 'Please enter your full name.' })
  @MaxLength(120, { message: 'Full name must be at most 120 characters.' })
  name!: string;

  @ApiProperty({ example: 'name@example.edu' })
  @NormalizeEmail()
  @IsString({ message: 'Enter a valid email address.' })
  @IsNotEmpty({ message: 'Please enter your email address.' })
  @MaxLength(254, { message: 'Enter a valid email address.' })
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  @ApiProperty({
    description: 'Field of study',
    enum: PROFESSIONS,
    example: 'Physiotherapy',
  })
  @Trim()
  @IsString({ message: 'Select your field of study.' })
  @IsNotEmpty({ message: 'Select your field of study.' })
  @IsIn(PROFESSIONS, { message: 'Select your field of study.' })
  profession!: string;

  @ApiProperty({
    description: 'Institution, chosen from the institutions list',
    example: 'Australian Chiropractic College (ACC) Adelaide',
  })
  @Trim()
  @IsString({ message: 'Select your institution.' })
  @IsNotEmpty({ message: 'Select your institution.' })
  @IsIn(INSTITUTIONS, {
    message: 'Please select an institution from the list.',
  })
  institution!: string;

  @ApiProperty({
    description: 'Year of study',
    enum: STUDY_YEARS,
    example: '3',
  })
  @Trim()
  @IsString({ message: 'Select your year of study.' })
  @IsNotEmpty({ message: 'Select your year of study.' })
  @IsIn(STUDY_YEARS, { message: 'Select your year of study.' })
  studyYear!: string;

  @ApiProperty({ minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString({ message: PASSWORD_MSG })
  @Length(PASSWORD_MIN, PASSWORD_MAX, { message: PASSWORD_MSG })
  password!: string;

  @ApiProperty({ description: 'Must match password' })
  @IsString({ message: 'Please confirm your password.' })
  @IsNotEmpty({ message: 'Please confirm your password.' })
  @MaxLength(PASSWORD_MAX, { message: 'Passwords do not match.' })
  confirmPassword!: string;

  @ApiProperty({
    example: true,
    description:
      'Educational disclaimer checkbox: not a diagnostic tool or a substitute for medical advice',
  })
  @Equals(true, {
    message: 'Please confirm you understand the educational disclaimer.',
  })
  acceptedEducationalDisclaimer!: boolean;

  @ApiProperty({
    example: true,
    description: 'Terms of use and privacy policy checkbox',
  })
  @Equals(true, {
    message: 'Please accept the terms of use and privacy policy.',
  })
  acceptedTerms!: boolean;

  @ApiPropertyOptional({
    example: 'WXR-RENSY-7K2Q',
    description: 'Study Buddy referral code',
  })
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

export class RefreshTokenDto {
  @ApiProperty({ description: 'Refresh token from login or the last refresh' })
  @IsString()
  @IsNotEmpty({ message: 'Your session has ended. Please log in again.' })
  @MaxLength(128, { message: 'Your session has ended. Please log in again.' })
  refreshToken!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description:
      'Refresh token of the session to end. Optional when a valid access token is sent.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  refreshToken?: string;
}

// ───────────── Responses ─────────────

export class SessionUserView {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ['student', 'admin'] }) role!: 'student' | 'admin';
  @ApiProperty({
    enum: AccountType,
    nullable: true,
    description: 'Null for admin accounts',
  })
  accountType!: AccountType | null;
  @ApiProperty() profession!: string;
  @ApiProperty() institution!: string;
  @ApiProperty() studyYear!: string;
  @ApiProperty() experience!: string;
  @ApiProperty() goal!: string;
  @ApiProperty() onboarded!: boolean;
  @ApiProperty({
    enum: PlanId,
    nullable: true,
    description: 'Null for admin accounts (full access, no plan)',
  })
  plan!: PlanId | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-01' })
  planStartedAt!: string | null;
  @ApiProperty({ enum: UserStatus }) status!: UserStatus;
}

export class UserResponse {
  @ApiProperty({ type: SessionUserView }) user!: SessionUserView;
}

export class AuthTokensResponse {
  @ApiProperty({ example: 'Bearer' }) tokenType!: 'Bearer';
  @ApiProperty({
    description:
      'Send as `Authorization: Bearer <accessToken>` on every request',
  })
  accessToken!: string;
  @ApiProperty({
    description: 'Access token lifetime in seconds',
    example: 900,
  })
  expiresIn!: number;
  @ApiProperty({ example: '2026-12-07T10:15:00.000Z' })
  accessTokenExpiresAt!: string;
  @ApiProperty({
    description:
      'Single use: exchange it at POST /auth/refresh for a new pair. Store it securely.',
  })
  refreshToken!: string;
  @ApiProperty({ example: '2027-01-06T10:00:00.000Z' })
  refreshTokenExpiresAt!: string;
  @ApiProperty({ type: SessionUserView }) user!: SessionUserView;
}

export class OkResponse {
  @ApiProperty({ example: true }) ok!: true;
}

export class ForgotPasswordResponse extends OkResponse {
  @ApiPropertyOptional({
    description:
      'DEVELOPMENT ONLY — never sent in production. Raw token for POST /auth/reset-password. Omitted for unknown emails and repeat requests within the cooldown.',
  })
  resetToken?: string;

  @ApiPropertyOptional({
    description: 'DEVELOPMENT ONLY — the link that was emailed.',
    example: 'http://localhost:3000/reset-password?token=…',
  })
  resetUrl?: string;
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
