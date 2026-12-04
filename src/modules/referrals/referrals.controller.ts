import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import {
  InviteBuddyDto,
  ReferralsResponse,
  ReferralView,
} from './dto/referrals.dto';
import { ReferralsService } from './referrals.service';

@ApiTags('Study Buddy')
@ApiSession()
@Controller('me/referrals')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  @ApiOperation({
    summary: 'B1 · Your referral code, invitations and tokens earned',
    description:
      'A buddy who signs up with your code is linked to you. When they buy a Semester or Annual pass, you get +3 and they get +2 Examiner attempts (once).',
  })
  @ApiOkResponse({ type: ReferralsResponse })
  @Get()
  overview(@CurrentAuth() auth: AuthContext) {
    return this.referrals.overview(auth.userId);
  }

  @ApiOperation({
    summary: 'B2 · Invite a study buddy (emails them your code; max 10 a day)',
  })
  @ApiCreatedResponse({ type: ReferralView })
  @ApiErrors(400, 409)
  @Post()
  invite(@CurrentAuth() auth: AuthContext, @Body() dto: InviteBuddyDto) {
    return this.referrals.invite(auth.userId, dto);
  }
}
