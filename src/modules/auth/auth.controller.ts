import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import { AuthService } from './auth.service';
import type { AuthContext } from './auth.types';
import {
  AllowSuspended,
  CurrentAuth,
  MaybeAuth,
  OptionalAuth,
  Public,
} from './decorators/auth.decorators';
import {
  AuthTokensResponse,
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  ForgotPasswordResponse,
  OkResponse,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  UserResponse,
} from './dto/auth.dto';

const MINUTE = 60_000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @ApiOperation({ summary: 'A1 · Create an account (does not sign in)' })
  @ApiOkResponse({ type: UserResponse })
  @ApiErrors(400, 409, 429)
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60 * MINUTE } })
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return { user: await this.auth.register(dto) };
  }

  @ApiOperation({
    summary: 'A2 · Sign in: returns an access token and a refresh token',
    description:
      'Send the access token as `Authorization: Bearer <accessToken>`. When it expires (401 `TOKEN_EXPIRED`), call `POST /auth/refresh` with the refresh token.',
  })
  @ApiOkResponse({ type: AuthTokensResponse })
  @ApiErrors(400, 401, 403, 429)
  @Public()
  @Throttle({ default: { limit: 20, ttl: MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, {
      ip: req.ip ?? 'unknown',
      userAgent: req.get('user-agent'),
    });
  }

  @ApiOperation({
    summary: 'A8 · Get a new access token (the refresh token is rotated)',
    description:
      'Each refresh token works once: store the new one from the response. Reusing an old refresh token signs that device out (401 `INVALID_REFRESH_TOKEN`).',
  })
  @ApiOkResponse({ type: AuthTokensResponse })
  @ApiErrors(400, 401, 403, 429)
  @Public()
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @ApiOperation({
    summary: 'A3 · Sign out this device (always succeeds)',
    description:
      'Ends the session of the access token and/or the refresh token in the body. Discard both tokens on the client.',
  })
  @ApiSession()
  @OptionalAuth() // works even when the access token has already expired
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(@Body() dto: LogoutDto, @MaybeAuth() auth?: AuthContext) {
    await this.auth.logout(dto.refreshToken, auth);
  }

  @ApiOperation({
    summary: 'A4 · Current user (suspended users get status "suspended")',
  })
  @ApiOkResponse({ type: UserResponse })
  @ApiSession()
  @AllowSuspended()
  @Get('me')
  async me(@CurrentAuth() auth: AuthContext) {
    return { user: await this.auth.me(auth.userId) };
  }

  @ApiOperation({
    summary:
      'A5 · Email a reset link (always 200, never reveals if the email exists)',
  })
  @ApiOkResponse({ type: ForgotPasswordResponse })
  @ApiErrors(400, 429)
  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    const dev = await this.auth.forgotPassword(dto.email);
    return { ok: true as const, ...dev };
  }

  @ApiOperation({
    summary:
      'A6 · Set a new password with the emailed token; signs out all devices',
  })
  @ApiOkResponse({ type: OkResponse })
  @ApiErrors(400, 429)
  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
    return { ok: true };
  }

  @ApiOperation({
    summary: 'A7 · Change password while signed in; signs out other devices',
  })
  @ApiOkResponse({ type: OkResponse })
  @ApiSession(400)
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('change-password')
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.auth.changePassword(auth, dto);
    return { ok: true };
  }
}
