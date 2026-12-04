import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import { UpdateProfileDto, UserSettingsDto } from './dto/me.dto';
import { UsersService } from './users.service';

/** The signed-in user's own profile and settings. Identity always comes from the session. */
@ApiTags('Me')
@ApiCookieAuth()
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @ApiOperation({
    summary: 'U1 · Update name, profession, institution, study year',
  })
  @Patch()
  async updateProfile(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateProfileDto,
  ) {
    return { user: await this.users.updateProfile(auth.userId, dto) };
  }

  @ApiOperation({ summary: 'U2 · Get settings (defaults if never saved)' })
  @Get('settings')
  getSettings(@CurrentAuth() auth: AuthContext) {
    return this.users.getSettings(auth.userId);
  }

  @ApiOperation({ summary: 'U3 · Replace settings' })
  @Put('settings')
  replaceSettings(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UserSettingsDto,
  ) {
    return this.users.replaceSettings(auth.userId, dto);
  }
}
