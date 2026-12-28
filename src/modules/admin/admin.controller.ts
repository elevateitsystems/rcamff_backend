import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiAdmin, ApiErrors, OkResponse } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth, Roles } from '../auth/decorators/auth.decorators';
import { AdminFacultyService } from './admin-faculty.service';
import { AdminCommerceService } from './admin-commerce.service';
import { AdminMembersService } from './admin-members.service';
import {
  AdminPaymentList,
  AdminPaymentsQuery,
  AdminPaymentView,
  GrantTokensDto,
  GrantTokensResponse,
} from './dto/admin-billing.dto';
import { AdminDashboardResponse } from './dto/admin-content.dto';
import {
  ApplyImportDto,
  ImportPreview,
  ImportResult,
  LastImport,
} from './dto/admin-import.dto';
import {
  CreateFacultyDto,
  FacultyCreditsResponse,
  FacultyListQuery,
  FacultyListResponse,
  FacultyView,
  UpdateFacultyDto,
} from './dto/admin-faculty.dto';
import {
  CreateAdminDto,
  MemberListQuery,
  MemberListResponse,
  MemberStatusDto,
  MemberView,
} from './dto/admin-members.dto';
import { PricingConfigDto } from './dto/admin-pricing.dto';
import {
  ImportBody,
  UploadBody,
  UploadFields,
  UploadResponse,
} from './dto/admin-uploads.dto';
import { KbImportService, MAX_IMPORT_BYTES } from './kb-import.service';
import {
  type IncomingFile,
  MAX_UPLOAD_BYTES,
  UploadsService,
} from './uploads.service';

// ───────────────────────── Members (UM1, UM2, UM4) ─────────────────────────

@ApiTags('Admin · Members')
@ApiAdmin()
@Roles('admin')
@Controller('admin/members')
export class AdminMembersController {
  constructor(
    private readonly members: AdminMembersService,
    private readonly commerce: AdminCommerceService,
  ) {}

  @ApiOperation({
    summary:
      'UM1 · Student and admin accounts (`role=admin` includes the super admin)',
  })
  @ApiOkResponse({ type: MemberListResponse })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: MemberListQuery): Promise<MemberListResponse> {
    return { members: await this.members.list(query) };
  }

  @ApiOperation({
    summary: 'UM2 · Add an admin (super admin only)',
    description:
      'The new admin receives an email with a single-use link (72 h) to choose their own password. Students sign up themselves.',
  })
  @ApiCreatedResponse({ type: MemberView })
  @ApiErrors(400, 409)
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateAdminDto) {
    return this.members.createAdmin(auth, dto);
  }

  @ApiOperation({
    summary: 'UM5 · Resend the set-your-password link (super admin only)',
    description:
      'For admins whose link expired or was lost (`canSignIn: false`). Sends a new 72 h link; older links stop working. 409 when the member already has a password or is suspended.',
  })
  @ApiOkResponse({ type: OkResponse })
  @ApiErrors(404, 409)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post(':id/setup-link')
  async setupLink(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    await this.members.resendSetupLink(auth, id);
    return { ok: true };
  }

  @ApiOperation({
    summary: 'UM4 · Suspend / restore a member',
    description:
      'Not allowed on yourself (403). Only a super admin can suspend admins. Suspending signs the member out everywhere.',
  })
  @ApiOkResponse({ type: MemberView })
  @ApiErrors(400, 404)
  @Patch(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: MemberStatusDto,
  ) {
    return this.members.setStatus(auth, id, dto.status);
  }

  @ApiOperation({
    summary: 'Add or remove Examiner attempts for a member',
    description:
      'Goodwill credits or corrections. Recorded in the member’s billing history with the reason. A balance cannot go below zero.',
  })
  @ApiCreatedResponse({ type: GrantTokensResponse })
  @ApiErrors(400, 404)
  @Post(':id/tokens')
  grant(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: GrantTokensDto,
  ) {
    return this.commerce.grantTokens(id, dto, auth.userId);
  }
}

// ───────────────────────── Faculty ─────────────────────────

@ApiTags('Admin · Faculty')
@ApiAdmin()
@Roles('admin')
@Controller('admin/faculty')
export class AdminFacultyController {
  constructor(private readonly faculty: AdminFacultyService) {}

  @ApiOperation({
    summary: 'Faculty credited on cases',
    description:
      'Use `status=active` for the contributor / reviewer picker. Faculty are not user accounts and cannot sign in.',
  })
  @ApiOkResponse({ type: FacultyListResponse })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: FacultyListQuery): Promise<FacultyListResponse> {
    return { faculty: await this.faculty.list(query) };
  }

  @ApiOperation({ summary: 'One faculty member' })
  @ApiOkResponse({ type: FacultyView })
  @ApiErrors(404)
  @Get(':id')
  get(@Param('id') id: string) {
    return this.faculty.get(id);
  }

  @ApiOperation({
    summary: 'Add a faculty member',
    description:
      '`founding` is forced to false without a designation. The id is generated from the name (e.g. `fac-grace-liu`).',
  })
  @ApiCreatedResponse({ type: FacultyView })
  @ApiErrors(400, 409)
  @Post()
  create(@Body() dto: CreateFacultyDto) {
    return this.faculty.create(dto);
  }

  @ApiOperation({
    summary: 'Update a faculty member',
    description:
      '`designation: null` removes the designation (and Founding Faculty). `active: false` hides them from the picker; existing case credits stay.',
  })
  @ApiOkResponse({ type: FacultyView })
  @ApiErrors(400, 404, 409)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateFacultyDto) {
    return this.faculty.update(id, dto);
  }

  @ApiOperation({
    summary: 'Delete a faculty member',
    description:
      'Only when they are not credited on any case (409 otherwise — set them inactive instead).',
  })
  @ApiNoContentResponse()
  @ApiErrors(404, 409)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.faculty.remove(id);
  }

  @ApiOperation({
    summary: 'Cases this faculty member contributed to or reviewed',
  })
  @ApiOkResponse({ type: FacultyCreditsResponse })
  @ApiErrors(404)
  @Get(':id/credits')
  credits(@Param('id') id: string) {
    return this.faculty.credits(id);
  }
}

// ───────────────────────── Pricing (PR1–PR3) ─────────────────────────

@ApiTags('Admin · Pricing')
@ApiAdmin()
@Roles('admin')
@Controller('admin/pricing')
export class AdminPricingController {
  constructor(private readonly commerce: AdminCommerceService) {}

  @ApiOperation({ summary: 'PR1 · Editable pricing config' })
  @ApiOkResponse({ type: PricingConfigDto })
  @Get()
  get() {
    return this.commerce.getPricing();
  }

  @ApiOperation({
    summary: 'PR2 · Save all plan and product edits',
    description:
      'Applies to new purchases straight away; existing passes and tokens are unchanged. Free Access is always $0 with no duration; paid passes need a duration ≥ 1 day; product tokens ≥ 1.',
  })
  @ApiOkResponse({ type: PricingConfigDto })
  @ApiErrors(400)
  @Put()
  save(@CurrentAuth() auth: AuthContext, @Body() dto: PricingConfigDto) {
    return this.commerce.savePricing(dto, auth.userId);
  }

  @ApiOperation({ summary: 'PR3 · Restore the shipped default prices' })
  @ApiOkResponse({ type: PricingConfigDto })
  @HttpCode(HttpStatus.OK)
  @Post('restore-defaults')
  restore(@CurrentAuth() auth: AuthContext) {
    return this.commerce.restorePricing(auth.userId);
  }
}

// ───────────────────────── Payments ─────────────────────────

@ApiTags('Admin · Payments')
@ApiAdmin()
@Roles('admin')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly commerce: AdminCommerceService) {}

  @ApiOperation({ summary: 'Payments, newest first (max 500)' })
  @ApiOkResponse({ type: AdminPaymentList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminPaymentsQuery): Promise<AdminPaymentList> {
    return { payments: await this.commerce.payments(query) };
  }

  @ApiOperation({
    summary: 'Refund a payment in full',
    description:
      'Refunds through Stripe and reverses the purchase immediately: tokens are removed and pass days are taken off (back to Free if none remain). The member gets a refund email. Referral rewards are not reversed.',
  })
  @ApiOkResponse({ type: AdminPaymentView })
  @ApiErrors(404, 422, 503)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post(':id/refund')
  refund(@Param('id') id: string) {
    return this.commerce.refund(id);
  }
}

// ───────────────────────── Uploads (F1) ─────────────────────────

@ApiTags('Admin · Uploads')
@ApiAdmin()
@Roles('admin')
@Controller('admin/uploads')
export class AdminUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @ApiOperation({
    summary: 'F1 · Upload an image, PDF or video (stored in MinIO)',
    description:
      'The file type is checked from its content, not its name. Files are stored in MinIO under a random name and the public URL is returned — save it in the content item (case view, KB image, toolkit thumbnail/PDF).',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadBody })
  @ApiCreatedResponse({ type: UploadResponse })
  @ApiErrors(400, 413, 503)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 },
    }),
  )
  @Post()
  upload(
    @Body() body: UploadFields,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<UploadResponse> {
    return this.uploads.store(body.purpose, file);
  }
}

// ───────────────────────── Knowledge Base import (I1–I3) ─────────────────────────

@ApiTags('Admin · Knowledge Base')
@ApiAdmin()
@Roles('admin')
@Controller('admin/knowledge-base/imports')
export class AdminKbImportController {
  constructor(private readonly imports: KbImportService) {}

  @ApiOperation({
    summary: 'I1 · Analyse a spreadsheet (CSV) — preview only',
    description:
      'Rows are matched by KB ID: `new`, `update` (with field changes), `unchanged` or `error`. Nothing changes until I2. Excel files: save as “CSV UTF-8” first.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportBody })
  @ApiCreatedResponse({ type: ImportPreview })
  @ApiErrors(400, 413)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 2 },
    }),
  )
  @Post()
  analyse(
    @CurrentAuth() auth: AuthContext,
    @UploadedFile() file: IncomingFile | undefined,
  ) {
    return this.imports.analyse(file, auth.userId);
  }

  @ApiOperation({
    summary: 'I3 · Last applied import (204 when there is none)',
  })
  @ApiOkResponse({ type: LastImport })
  @ApiNoContentResponse()
  @Get('latest')
  async latest(@Res({ passthrough: true }) res: Response) {
    const last = await this.imports.latest();
    if (!last) res.status(HttpStatus.NO_CONTENT);
    return last ?? undefined;
  }

  @ApiOperation({
    summary: 'I2 · Apply an analysed import',
    description:
      'Creates new articles (as drafts by default) and updates changed ones; unchanged and invalid rows are skipped. Each preview can be applied once, within 24 hours.',
  })
  @ApiOkResponse({ type: ImportResult })
  @ApiErrors(400, 404, 409)
  @HttpCode(HttpStatus.OK)
  @Post(':id/apply')
  apply(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: ApplyImportDto,
  ) {
    return this.imports.apply(id, dto.asDrafts ?? true, auth.userId);
  }
}

// ───────────────────────── Dashboard (AD1) ─────────────────────────

@ApiTags('Admin · Dashboard')
@ApiAdmin()
@Roles('admin')
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly commerce: AdminCommerceService) {}

  @ApiOperation({ summary: 'AD1 · Content, member and revenue counts' })
  @ApiOkResponse({ type: AdminDashboardResponse })
  @Get()
  get() {
    return this.commerce.dashboard();
  }
}
