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
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiAdmin, ApiErrors } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth, Roles } from '../auth/decorators/auth.decorators';
import { AdminCaseDto, CaseInputDto } from '../content/dto/case.dto';
import {
  AdminGlossaryTermDto,
  AdminKbArticleDto,
  AdminTestimonialDto,
  AdminToolkitResourceDto,
  GlossaryTermInputDto,
  KbArticleInputDto,
  TestimonialInputDto,
  ToolkitResourceInputDto,
} from '../content/dto/learning-content.dto';
import { AdminContentService } from './admin-content.service';
import {
  AdminArticleList,
  AdminCaseList,
  AdminGlossaryList,
  AdminListQuery,
  AdminTestimonialList,
  AdminToolkitList,
  SetStatusDto,
} from './dto/admin-content.dto';

/*
 * M1–M6 for each collection. Restore-defaults (M7) is intentionally not provided:
 * it is a demo feature; `yarn db:seed --force` covers fresh environments.
 */

@ApiTags('Admin · Cases')
@ApiAdmin()
@Roles('admin')
@Controller('admin/cases')
export class AdminCasesController {
  constructor(private readonly content: AdminContentService) {}

  @ApiOperation({
    summary: 'M1 · All cases, including drafts and hidden fields',
  })
  @ApiOkResponse({ type: AdminCaseList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminListQuery): Promise<AdminCaseList> {
    return { cases: await this.content.listCases(query) };
  }

  @ApiOperation({ summary: 'M2 · One case (full)' })
  @ApiOkResponse({ type: AdminCaseDto })
  @ApiErrors(404)
  @Get(':id')
  get(@Param('id') id: string) {
    return this.content.getCase(id);
  }

  @ApiOperation({
    summary: 'M3 · Create a case',
    description:
      '`id` is generated from the title when omitted. `caseType` is derived from the number of views. Rubric points must total 100; contributor and reviewer must be different faculty members.',
  })
  @ApiCreatedResponse({ type: AdminCaseDto })
  @ApiErrors(400, 409)
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CaseInputDto) {
    return this.content.createCase(dto, auth.userId);
  }

  @ApiOperation({ summary: 'M4 · Replace a case' })
  @ApiOkResponse({ type: AdminCaseDto })
  @ApiErrors(400, 404, 409)
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: CaseInputDto,
  ) {
    return this.content.updateCase(id, dto, auth.userId);
  }

  @ApiOperation({ summary: 'M5 · Publish / unpublish a case' })
  @ApiOkResponse({ type: AdminCaseDto })
  @ApiErrors(400, 404)
  @Patch(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.content.setCaseStatus(id, dto.status, auth.userId);
  }

  @ApiOperation({
    summary: 'M6 · Delete a case',
    description:
      'Submitted reports keep their own copy of the case. Blocked (409) while Examiner attempts are in progress.',
  })
  @ApiNoContentResponse()
  @ApiErrors(404, 409)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.content.deleteCase(id);
  }
}

@ApiTags('Admin · Knowledge Base')
@ApiAdmin()
@Roles('admin')
@Controller('admin/articles')
export class AdminArticlesController {
  constructor(private readonly content: AdminContentService) {}

  @ApiOperation({ summary: 'M1 · All articles, including drafts and AI notes' })
  @ApiOkResponse({ type: AdminArticleList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminListQuery): Promise<AdminArticleList> {
    return { articles: await this.content.listArticles(query) };
  }

  @ApiOperation({ summary: 'M2 · One article (by slug)' })
  @ApiOkResponse({ type: AdminKbArticleDto })
  @ApiErrors(404)
  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.content.getArticle(slug);
  }

  @ApiOperation({
    summary: 'M3 · Create an article',
    description:
      '`kbId` must be unique and can never change. `slug` is generated from the title when omitted.',
  })
  @ApiCreatedResponse({ type: AdminKbArticleDto })
  @ApiErrors(400, 409)
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: KbArticleInputDto) {
    return this.content.createArticle(dto, auth.userId);
  }

  @ApiOperation({
    summary: 'M4 · Replace an article (kbId and slug are fixed)',
  })
  @ApiOkResponse({ type: AdminKbArticleDto })
  @ApiErrors(400, 404, 409)
  @Put(':slug')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('slug') slug: string,
    @Body() dto: KbArticleInputDto,
  ) {
    return this.content.updateArticle(slug, dto, auth.userId);
  }

  @ApiOperation({ summary: 'M5 · Publish / unpublish an article' })
  @ApiOkResponse({ type: AdminKbArticleDto })
  @ApiErrors(400, 404)
  @Patch(':slug/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('slug') slug: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.content.setArticleStatus(slug, dto.status, auth.userId);
  }

  @ApiOperation({ summary: 'M6 · Delete an article' })
  @ApiNoContentResponse()
  @ApiErrors(404)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':slug')
  remove(@Param('slug') slug: string) {
    return this.content.deleteArticle(slug);
  }
}

@ApiTags('Admin · Glossary')
@ApiAdmin()
@Roles('admin')
@Controller('admin/glossary')
export class AdminGlossaryController {
  constructor(private readonly content: AdminContentService) {}

  @ApiOperation({ summary: 'M1 · All glossary terms' })
  @ApiOkResponse({ type: AdminGlossaryList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminListQuery): Promise<AdminGlossaryList> {
    return { terms: await this.content.listTerms(query) };
  }

  @ApiOperation({ summary: 'M2 · One term (by slug)' })
  @ApiOkResponse({ type: AdminGlossaryTermDto })
  @ApiErrors(404)
  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.content.getTerm(slug);
  }

  @ApiOperation({
    summary: 'M3 · Create a term (term must be unique, case-insensitive)',
  })
  @ApiCreatedResponse({ type: AdminGlossaryTermDto })
  @ApiErrors(400, 409)
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: GlossaryTermInputDto) {
    return this.content.createTerm(dto, auth.userId);
  }

  @ApiOperation({ summary: 'M4 · Replace a term' })
  @ApiOkResponse({ type: AdminGlossaryTermDto })
  @ApiErrors(400, 404, 409)
  @Put(':slug')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('slug') slug: string,
    @Body() dto: GlossaryTermInputDto,
  ) {
    return this.content.updateTerm(slug, dto, auth.userId);
  }

  @ApiOperation({ summary: 'M5 · Publish / unpublish a term' })
  @ApiOkResponse({ type: AdminGlossaryTermDto })
  @ApiErrors(400, 404)
  @Patch(':slug/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('slug') slug: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.content.setTermStatus(slug, dto.status, auth.userId);
  }

  @ApiOperation({ summary: 'M6 · Delete a term' })
  @ApiNoContentResponse()
  @ApiErrors(404)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':slug')
  remove(@Param('slug') slug: string) {
    return this.content.deleteTerm(slug);
  }
}

@ApiTags('Admin · Toolkit')
@ApiAdmin()
@Roles('admin')
@Controller('admin/toolkit')
export class AdminToolkitController {
  constructor(private readonly content: AdminContentService) {}

  @ApiOperation({ summary: 'M1 · All toolkit resources' })
  @ApiOkResponse({ type: AdminToolkitList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminListQuery): Promise<AdminToolkitList> {
    return { resources: await this.content.listToolkit(query) };
  }

  @ApiOperation({ summary: 'M2 · One resource' })
  @ApiOkResponse({ type: AdminToolkitResourceDto })
  @ApiErrors(404)
  @Get(':id')
  get(@Param('id') id: string) {
    return this.content.getToolkit(id);
  }

  @ApiOperation({ summary: 'M3 · Create a resource (title must be unique)' })
  @ApiCreatedResponse({ type: AdminToolkitResourceDto })
  @ApiErrors(400, 409)
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ToolkitResourceInputDto,
  ) {
    return this.content.createToolkit(dto, auth.userId);
  }

  @ApiOperation({ summary: 'M4 · Replace a resource' })
  @ApiOkResponse({ type: AdminToolkitResourceDto })
  @ApiErrors(400, 404, 409)
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: ToolkitResourceInputDto,
  ) {
    return this.content.updateToolkit(id, dto, auth.userId);
  }

  @ApiOperation({ summary: 'M5 · Publish / unpublish a resource' })
  @ApiOkResponse({ type: AdminToolkitResourceDto })
  @ApiErrors(400, 404)
  @Patch(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.content.setToolkitStatus(id, dto.status, auth.userId);
  }

  @ApiOperation({ summary: 'M6 · Delete a resource' })
  @ApiNoContentResponse()
  @ApiErrors(404)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.content.deleteToolkit(id);
  }
}

@ApiTags('Admin · Testimonials')
@ApiAdmin()
@Roles('admin')
@Controller('admin/testimonials')
export class AdminTestimonialsController {
  constructor(private readonly content: AdminContentService) {}

  @ApiOperation({ summary: 'M1 · All testimonials (drafts = pending review)' })
  @ApiOkResponse({ type: AdminTestimonialList })
  @ApiErrors(400)
  @Get()
  async list(@Query() query: AdminListQuery): Promise<AdminTestimonialList> {
    return { testimonials: await this.content.listTestimonials(query) };
  }

  @ApiOperation({ summary: 'M2 · One testimonial' })
  @ApiOkResponse({ type: AdminTestimonialDto })
  @ApiErrors(404)
  @Get(':id')
  get(@Param('id') id: string) {
    return this.content.getTestimonial(id);
  }

  @ApiOperation({ summary: 'M3 · Create a testimonial (draft by default)' })
  @ApiCreatedResponse({ type: AdminTestimonialDto })
  @ApiErrors(400, 409)
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: TestimonialInputDto) {
    return this.content.createTestimonial(dto, auth.userId);
  }

  @ApiOperation({ summary: 'M4 · Replace a testimonial' })
  @ApiOkResponse({ type: AdminTestimonialDto })
  @ApiErrors(400, 404)
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: TestimonialInputDto,
  ) {
    return this.content.updateTestimonial(id, dto, auth.userId);
  }

  @ApiOperation({ summary: 'M5 · Publish / unpublish a testimonial' })
  @ApiOkResponse({ type: AdminTestimonialDto })
  @ApiErrors(400, 404)
  @Patch(':id/status')
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.content.setTestimonialStatus(id, dto.status, auth.userId);
  }

  @ApiOperation({ summary: 'M6 · Delete a testimonial' })
  @ApiNoContentResponse()
  @ApiErrors(404)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.content.deleteTestimonial(id);
  }
}
