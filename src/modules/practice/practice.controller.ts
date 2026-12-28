import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import { AttemptsService } from './attempts.service';
import { DraftsService } from './drafts.service';
import {
  AttemptListQuery,
  AttemptListResponse,
  AttemptResponse,
  CreateDraftDto,
  DraftListResponse,
  DraftView,
  ProgressResponse,
  ReportListResponse,
  ReportView,
  SaveAttemptDto,
  StartAttemptDto,
  StartAttemptResponse,
  SubmitAttemptDto,
  SubmitAttemptResponse,
  SubmitCoachReportDto,
  UpdateDraftDto,
} from './dto/practice.dto';
import { ReportsService } from './reports.service';

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

@ApiSession()
@Controller('me')
export class PracticeController {
  constructor(
    private readonly drafts: DraftsService,
    private readonly reports: ReportsService,
    private readonly attempts: AttemptsService,
  ) {}

  // ───────────── Coach drafts (D1–D4) ─────────────

  @ApiTags('Coach drafts')
  @ApiOperation({
    summary: 'D1 · Your Coach drafts, most recently edited first',
  })
  @ApiQuery({ name: 'caseId', required: false })
  @ApiOkResponse({ type: DraftListResponse })
  @Get('drafts')
  async listDrafts(
    @CurrentAuth() auth: AuthContext,
    @Query('caseId') caseId?: unknown,
  ) {
    return { drafts: await this.drafts.list(auth.userId, str(caseId)) };
  }

  @ApiTags('Coach drafts')
  @ApiOperation({ summary: 'D2 · Create a draft (first autosave)' })
  @ApiCreatedResponse({ type: DraftView })
  @ApiErrors(400, 404, 422)
  @Post('drafts')
  createDraft(@CurrentAuth() auth: AuthContext, @Body() dto: CreateDraftDto) {
    return this.drafts.create(auth.userId, dto);
  }

  @ApiTags('Coach drafts')
  @ApiOperation({ summary: 'D3 · Update draft sections (autosave, ~700 ms)' })
  @ApiOkResponse({ type: DraftView })
  @ApiErrors(400, 404)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Patch('drafts/:id')
  updateDraft(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateDraftDto,
  ) {
    return this.drafts.update(auth.userId, id, dto);
  }

  @ApiTags('Coach drafts')
  @ApiOperation({ summary: 'D4 · Delete a draft ("Clear Report")' })
  @ApiNoContentResponse()
  @ApiErrors(404)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('drafts/:id')
  removeDraft(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.drafts.remove(auth.userId, id);
  }

  // ───────────── Reports (R1–R4) ─────────────

  @ApiTags('Reports')
  @ApiOperation({
    summary:
      'R1 · Submit a Coach report → marked by AI → stored (draft deleted)',
    description:
      'Marked by AI against the case rubric; the score is calculated on the server. The reply can take up to about 80 seconds and includes the Gold Standard. ' +
      'If marking fails: 503 `MARKING_UNAVAILABLE`, no report is created and the draft is kept — submit again. ' +
      'Idempotent: re-submitting the same `draftId` or `Idempotency-Key` returns the existing report with 200. ' +
      'Blocked with 403 `CASE_LOCKED` or 422 `COACH_LIMIT_REACHED` (free users get one Coach submission per free case).',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'A repeat with the same key returns the existing report',
  })
  @ApiCreatedResponse({ type: ReportView })
  @ApiOkResponse({
    type: ReportView,
    description: 'Already submitted (idempotent repeat)',
  })
  @ApiErrors(400, 404, 422, 503)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('reports/coach')
  async submitCoach(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SubmitCoachReportDto,
    @Res({ passthrough: true }) res: Response,
    @Headers('idempotency-key') key?: string,
  ) {
    const { report, created } = await this.reports.submitCoach(
      auth.userId,
      dto,
      key,
    );
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return report;
  }

  @ApiTags('Reports')
  @ApiOperation({
    summary: 'R2 · Your submitted reports with feedback, newest first',
  })
  @ApiOkResponse({ type: ReportListResponse })
  @Get('reports')
  async listReports(@CurrentAuth() auth: AuthContext) {
    return { reports: await this.reports.list(auth.userId) };
  }

  @ApiTags('Reports')
  @ApiOperation({ summary: 'R3 · One of your reports, with the Gold Standard' })
  @ApiOkResponse({ type: ReportView })
  @ApiErrors(404)
  @Get('reports/:id')
  getReport(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.reports.get(auth.userId, id);
  }

  @ApiTags('Reports')
  @ApiOperation({ summary: 'R4 · Progress summary and recommended next case' })
  @ApiOkResponse({ type: ProgressResponse })
  @Get('progress')
  progress(@CurrentAuth() auth: AuthContext) {
    return this.reports.progress(auth.userId);
  }

  // ───────────── Examiner attempts (E1–E5) ─────────────

  @ApiTags('Examiner attempts')
  @ApiOperation({
    summary: 'E1 · Start (or resume) an Examiner attempt — uses 1 token',
    description:
      'Idempotent per case: while an attempt is active it is returned with `charged: false` (200) and no token is used. ' +
      'A new attempt returns 201 with `charged: true`. The timer is wall-clock based on the server.',
  })
  @ApiCreatedResponse({ type: StartAttemptResponse })
  @ApiOkResponse({
    type: StartAttemptResponse,
    description: 'Resumed (no charge)',
  })
  @ApiErrors(404, 422)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('exam-attempts')
  async start(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: StartAttemptDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.attempts.start(auth.userId, dto.caseId);
    res.status(result.charged ? HttpStatus.CREATED : HttpStatus.OK);
    return result;
  }

  @ApiTags('Examiner attempts')
  @ApiOperation({
    summary:
      'E2 · Your attempts (expired ones are marked in the background and stay `active` until then)',
  })
  @ApiOkResponse({ type: AttemptListResponse })
  @Get('exam-attempts')
  listAttempts(@CurrentAuth() auth: AuthContext, @Query() q: AttemptListQuery) {
    return this.attempts.list(auth.userId, q.status);
  }

  @ApiTags('Examiner attempts')
  @ApiOperation({ summary: 'E3 · One attempt with timer data' })
  @ApiOkResponse({ type: AttemptResponse })
  @ApiErrors(404)
  @Get('exam-attempts/:id')
  getAttempt(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.attempts.get(auth.userId, id);
  }

  @ApiTags('Examiner attempts')
  @ApiOperation({
    summary: 'E4 · Autosave the REPORT and CLINICAL IMPRESSION (~500 ms)',
    description:
      '409 `ATTEMPT_NOT_ACTIVE` once submitted; 422 `ATTEMPT_EXPIRED` after the deadline + 10 s grace (the attempt is then auto-submitted).',
  })
  @ApiOkResponse({ type: AttemptResponse })
  @ApiErrors(400, 404, 409, 422)
  @Throttle({ default: { limit: 180, ttl: 60_000 } })
  @Patch('exam-attempts/:id')
  saveAttempt(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SaveAttemptDto,
  ) {
    return this.attempts.save(auth.userId, id, dto);
  }

  @ApiTags('Examiner attempts')
  @ApiOperation({
    summary: 'E5 · Submit for marking',
    description:
      'Manual submit needs a clinical impression. After the deadline + grace only the last autosave counts and the report is marked as timed out. ' +
      'Marked by AI; the reply can take up to about 80 seconds. If marking fails: 503 `MARKING_UNAVAILABLE`, the attempt and its text are kept and submitting again uses no extra token. ' +
      'Idempotent: an already-submitted attempt returns its existing report.',
  })
  @ApiOkResponse({ type: SubmitAttemptResponse })
  @ApiErrors(400, 404, 503)
  @HttpCode(HttpStatus.OK)
  @Post('exam-attempts/:id/submit')
  submitAttempt(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SubmitAttemptDto,
  ) {
    return this.attempts.submit(auth.userId, id, dto);
  }
}
