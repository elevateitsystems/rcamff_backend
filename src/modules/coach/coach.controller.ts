import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import { CoachService } from './coach.service';
import { CoachMessageView, CoachRequestDto } from './dto/coach.dto';

@ApiTags('AI Coach')
@ApiSession()
@Controller('coach')
export class CoachController {
  constructor(private readonly coach: CoachService) {}

  @ApiOperation({
    summary: 'X1 · Radiographic Coach — one coaching step for a report section',
    description: [
      'Only for cases you can open in Coach Mode (403 `CASE_LOCKED` otherwise).',
      '',
      '- `stage` — next step of the help ladder for the section (send how many steps were already shown, 0–4): guiding question → hint → explanation → Knowledge Base reading → done.',
      '- `terminology` — accepted terms with glossary links.',
      '- `check` — AI feedback on `sectionText` (structure, coverage, terminology). It never says whether a finding is right.',
      '- `reply` — AI answer to `question`. Requests for the diagnosis or findings are refused.',
      '',
      'The AI never receives the diagnosis, Gold Standard or rubric. If the AI is unavailable or the daily limit is reached, built-in guidance answers instead (`source: "guide"`).',
    ].join('\n'),
  })
  @ApiOkResponse({ type: CoachMessageView })
  @ApiErrors(400, 404, 422)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('respond')
  respond(@CurrentAuth() auth: AuthContext, @Body() dto: CoachRequestDto) {
    return this.coach.respond(auth, dto);
  }
}
