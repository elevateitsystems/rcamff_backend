import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { Role } from '../../../../common/guard/role/role.enum';

export class CreateUserAdminDto {
  @IsNotEmpty()
  @IsString()
  @ApiProperty({
    description: 'The name of the user',
    example: 'John Doe',
  })
  name: string;

  @IsNotEmpty()
  @IsEmail()
  @ApiProperty({
    description: 'The email of the user',
    example: 'john.doe@example.com',
  })
  email: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @ApiProperty({
    description: 'The password of the user',
    example: 'password',
  })
  password: string;

  @IsOptional()
  @IsIn(Object.values(Role))
  @ApiPropertyOptional({
    description:
      'User role. Only a super admin can assign admin or super_admin. Defaults to student.',
    enum: Role,
    example: Role.STUDENT,
  })
  type?: Role;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({
    description: 'The avatar of the user',
    example: 'avatar.png',
  })
  avatar?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({
    description: 'The date of birth of the user',
    example: '1990-01-01',
  })
  date_of_birth?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({
    description: 'The gender of the user',
    example: 'male',
  })
  gender?: string;


  @IsOptional()
  @IsString()
  @ApiPropertyOptional({
    description: 'The location of the user',
    example: 'New York, USA',
  })
  address?: string;
}
