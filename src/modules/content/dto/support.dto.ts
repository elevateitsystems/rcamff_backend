import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail, Trim } from '../../../common/validation/transforms';

export const SUPPORT_TOPICS = [
  'Account & sign-in',
  'Subscription & billing',
  'Reporting workspace',
  'Feedback & marking',
  'Learning resources',
  'Something else',
] as const;

/** S2 — Support page contact form. */
export class SupportMessageDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your name.' })
  @MaxLength(120)
  name!: string;

  @NormalizeEmail()
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  @ApiProperty({ enum: SUPPORT_TOPICS })
  @IsIn(SUPPORT_TOPICS, { message: 'Please choose a topic.' })
  topic!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please tell us how we can help.' })
  @MaxLength(5000, {
    message: 'Please keep your message under 5000 characters.',
  })
  message!: string;
}
