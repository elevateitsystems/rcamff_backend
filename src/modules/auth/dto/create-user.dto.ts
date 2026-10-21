import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  MinLength,
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export enum AccountType {
  STUDENT = 'student',
  EDUCATOR = 'educator',
  HEALTHCARE_PROFESSIONAL = 'healthcare_professional',
}

@ValidatorConstraint({ name: 'passwordsMatch', async: false })
class PasswordsMatch implements ValidatorConstraintInterface {
  validate(value: string, args: ValidationArguments) {
    return value === (args.object as CreateUserDto).password;
  }

  defaultMessage() {
    return 'Confirm password must match password';
  }
}

const isTrue = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1';

export class CreateUserDto {
  @IsNotEmpty()
  @ApiProperty({
    description: 'Full name',
    example: 'Sarah Jenkins',
  })
  name?: string;

  @IsNotEmpty()
  @IsEmail()
  @ApiProperty({
    description: 'Email',
    example: 'name@example.edu',
  })
  email?: string;

  @IsNotEmpty()
  @IsEnum(AccountType)
  @ApiProperty({
    description: 'Account type',
    enum: AccountType,
    example: AccountType.STUDENT,
  })
  account_type: AccountType;

  @IsNotEmpty()
  @MinLength(8, { message: 'Password should be minimum 8' })
  @ApiProperty({
    description: 'Password',
    example: 'password123',
  })
  password: string;

  @IsNotEmpty()
  @Validate(PasswordsMatch)
  @ApiProperty({
    description: 'Confirm password',
    example: 'password123',
  })
  password_confirmation: string;

  @Transform(isTrue)
  @Equals(true, {
    message:
      'You must confirm that WriteXrayReports is for educational purposes only',
  })
  @ApiProperty({
    description: 'Educational-use acknowledgement',
    example: true,
  })
  agreed_educational_disclaimer: boolean;

  @Transform(isTrue)
  @Equals(true, {
    message: 'You must agree to the terms of use and privacy policy',
  })
  @ApiProperty({
    description: 'Terms of use and privacy policy agreement',
    example: true,
  })
  agreed_terms: boolean;

  @ValidateIfAccount(AccountType.STUDENT)
  @IsNotEmpty()
  @ApiProperty({
    description: 'Student field of study',
    example: 'Chiropractic',
    required: false,
  })
  field_of_study?: string;

  @ValidateIfAccount(AccountType.STUDENT, AccountType.EDUCATOR)
  @IsNotEmpty()
  @ApiProperty({
    description: 'Institution. Required for students and educators',
    example: 'Example University',
    required: false,
  })
  institution?: string;

  @ValidateIfAccount(AccountType.STUDENT)
  @IsNotEmpty()
  @ApiProperty({
    description: 'Student year of study',
    example: 'Year 2',
    required: false,
  })
  year_of_study?: string;

  @ValidateIfAccount(AccountType.EDUCATOR)
  @IsNotEmpty()
  @ApiProperty({
    description: 'Educator role',
    example: 'Lecturer',
    required: false,
  })
  role?: string;

  @ValidateIfAccount(AccountType.HEALTHCARE_PROFESSIONAL)
  @IsNotEmpty()
  @ApiProperty({
    description: 'Healthcare profession',
    example: 'Chiropractic',
    required: false,
  })
  profession?: string;

  @IsOptional()
  @ApiProperty({
    description: 'Healthcare workplace or organisation',
    example: 'City Clinic',
    required: false,
  })
  workplace?: string;

  @IsOptional()
  @ApiProperty({
    description: 'Healthcare years of experience',
    example: '5-10',
    required: false,
  })
  years_of_experience?: string;

  @IsOptional()
  @ApiProperty({
    description: 'Phone number',
    example: '+1234567890',
    required: false,
  })
  phone_number?: string;

  @IsOptional()
  @ApiProperty({
    description: 'Date of birth',
    example: '1990-01-01',
    required: false,
  })
  date_of_birth?: string;

  @IsOptional()
  @ApiProperty({
    description: 'System user type',
    example: 'user',
    required: false,
  })
  type?: string;

  @IsOptional()
  @ApiProperty({
    description: 'Avatar path',
    example: 'uploads/avatar12345.png',
    required: false,
  })
  avatar?: string;
}

function ValidateIfAccount(...types: AccountType[]) {
  return ValidateIf((dto: CreateUserDto) => types.includes(dto.account_type));
}

const sharedRegistrationProperties = {
  name: { type: 'string', example: 'Sarah Jenkins' },
  email: { type: 'string', example: 'name@example.edu' },
  password: { type: 'string', example: 'password123', minLength: 8 },
  password_confirmation: { type: 'string', example: 'password123' },
  agreed_educational_disclaimer: { type: 'boolean', example: true },
  agreed_terms: { type: 'boolean', example: true },
};

const sharedRegistrationRequired = [
  'name',
  'email',
  'account_type',
  'password',
  'password_confirmation',
  'agreed_educational_disclaimer',
  'agreed_terms',
];

export const studentRegistrationSchema = {
  title: 'Student',
  type: 'object',
  required: [
    ...sharedRegistrationRequired,
    'field_of_study',
    'institution',
    'year_of_study',
  ],
  properties: {
    account_type: { type: 'string', enum: ['student'], example: 'student' },
    ...sharedRegistrationProperties,
    field_of_study: { type: 'string', example: 'Chiropractic' },
    institution: { type: 'string', example: 'Example University' },
    year_of_study: { type: 'string', example: 'Year 2' },
  },
};

export const educatorRegistrationSchema = {
  title: 'Educator',
  type: 'object',
  required: [...sharedRegistrationRequired, 'role', 'institution'],
  properties: {
    account_type: { type: 'string', enum: ['educator'], example: 'educator' },
    ...sharedRegistrationProperties,
    role: { type: 'string', example: 'Lecturer' },
    institution: { type: 'string', example: 'Example University' },
  },
};

export const registrationExamples = {
  Student: {
    summary: 'Student',
    description: 'Shows field of study, institution, and year of study.',
    value: {
      account_type: 'student',
      name: 'John Doe',
      email: 'john.doe@example.com',
      password: 'password123',
      password_confirmation: 'password123',
      agreed_educational_disclaimer: true,
      agreed_terms: true,
      field_of_study: 'Chiropractic',
      institution: 'Example University',
      year_of_study: 'Year 2',
    },
  },
  Educator: {
    summary: 'Educator',
    description: 'Shows role and institution.',
    value: {
      account_type: 'educator',
      name: 'Sarah Jenkins',
      email: 'sarah.jenkins@example.com',
      password: 'password123',
      password_confirmation: 'password123',
      agreed_educational_disclaimer: true,
      agreed_terms: true,
      role: 'Lecturer',
      institution: 'Example University',
    },
  },
  HealthcareProfessional: {
    summary: 'Healthcare Professional',
    description: 'Shows profession, and optional workplace and years of experience.',
    value: {
      account_type: 'healthcare_professional',
      name: 'Jane Smith',
      email: 'jane.smith@example.com',
      password: 'password123',
      password_confirmation: 'password123',
      agreed_educational_disclaimer: true,
      agreed_terms: true,
      profession: 'Chiropractic',
      workplace: 'City Clinic',
      years_of_experience: '5-10',
    },
  },
};

export const healthcareProfessionalRegistrationSchema = {
  title: 'Healthcare Professional',
  type: 'object',
  required: [...sharedRegistrationRequired, 'profession'],
  properties: {
    account_type: {
      type: 'string',
      enum: ['healthcare_professional'],
      example: 'healthcare_professional',
    },
    ...sharedRegistrationProperties,
    profession: { type: 'string', example: 'Chiropractic' },
    workplace: { type: 'string', example: 'City Clinic' },
    years_of_experience: { type: 'string', example: '5-10' },
  },
};
