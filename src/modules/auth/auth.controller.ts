import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AppConfig } from '../../config/app-config';
import { AuthService } from './auth.service';
import type { AuthContext } from './auth.types';
import {
  AllowSuspended,
  CurrentAuth,
  Public,
} from './decorators/auth.decorators';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import {
  clearSessionCookie,
  sessionCookieName,
  setSessionCookie,
} from './session-cookie';

const MINUTE = 60_000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  private readonly secure: boolean;
  private readonly cookieName: string;

  constructor(
    private readonly auth: AuthService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.secure = config.get('cookieSecure', { infer: true });
    this.cookieName = sessionCookieName(this.secure);
  }

  private cookieToken(req: Request): string | undefined {
    const v: unknown = req.cookies?.[this.cookieName];
    return typeof v === 'string' ? v : undefined;
  }

  @ApiOperation({ summary: 'A1 · Create an account (does not sign in)' })
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60 * MINUTE } })
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return { user: await this.auth.register(dto) };
  }

  @ApiOperation({ summary: 'A2 · Sign in; sets the session cookie' })
  @Public()
  @Throttle({ default: { limit: 20, ttl: MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, token, expiresAt } = await this.auth.login(
      dto,
      { ip: req.ip ?? 'unknown', userAgent: req.get('user-agent') },
      this.cookieToken(req),
    );
    setSessionCookie(res, this.secure, token, expiresAt);
    return { user };
  }

  @ApiOperation({
    summary: 'A3 · Sign out (always succeeds, clears the cookie)',
  })
  @Public() // works even when the session has already expired
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.cookieToken(req);
    if (token) await this.auth.revokeToken(token);
    clearSessionCookie(res, this.secure);
  }

  @ApiOperation({
    summary: 'A4 · Current user (suspended users get status "suspended")',
  })
  @ApiCookieAuth()
  @AllowSuspended()
  @Get('me')
  async me(@CurrentAuth() auth: AuthContext) {
    return { user: await this.auth.me(auth.userId) };
  }

  @ApiOperation({
    summary:
      'A5 · Email a reset link (always 200, never reveals if the email exists)',
  })
  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
    return { ok: true };
  }

  @ApiOperation({
    summary:
      'A6 · Set a new password with the emailed token; signs out all devices',
  })
  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.resetPassword(dto);
    clearSessionCookie(res, this.secure);
    return { ok: true };
  }

  @ApiOperation({
    summary: 'A7 · Change password while signed in; signs out other devices',
  })
  @ApiCookieAuth()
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
