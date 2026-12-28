import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Redirect,
  Req,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ApiErrors, OkResponse } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import {
  MaybeAuth,
  OptionalAuth,
  Public,
} from '../auth/decorators/auth.decorators';
import { KB_REGIONS, KNOWLEDGE_TYPES } from './content.constants';
import { RegionListResponse } from './dto/case.dto';
import { REGION_CHECKLISTS } from './region-checklists';
import { reportSectionViews } from './region-sections';
import {
  GlossaryListResponse,
  GlossaryTermDto,
  KbArticleDto,
  KbArticleListResponse,
  TestimonialListResponse,
  ToolkitListResponse,
} from './dto/learning-content.dto';
import { SupportMessageDto } from './dto/support.dto';
import { PublicContentService } from './public-content.service';

const CACHE = 'public, max-age=60';
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

@ApiTags('Learning resources')
@Controller()
export class PublicContentController {
  constructor(private readonly content: PublicContentService) {}

  @ApiOperation({
    summary:
      'R0 · Body regions, with the headings of the six report sections for each',
    description:
      'Use it for region filters, the focus-region picker and the admin case form. The section keys are the same for every region; only headings and helper texts change.',
  })
  @ApiOkResponse({ type: RegionListResponse })
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('regions')
  regions(): RegionListResponse {
    return {
      regions: Object.entries(REGION_CHECKLISTS).map(([region, c]) => ({
        region,
        category: c.category,
        toolkitId: c.toolkitId,
        sections: reportSectionViews(region),
      })),
    };
  }

  @ApiOperation({
    summary:
      'K1 · Published Knowledge Base articles (internal AI fields are never included)',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    description: 'Search title, KB ID, summary, keywords',
  })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'region', required: false, enum: KB_REGIONS })
  @ApiQuery({ name: 'type', required: false, enum: KNOWLEDGE_TYPES })
  @ApiOkResponse({ type: KbArticleListResponse })
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('knowledge-base')
  async articles(@Query() query: Record<string, unknown>) {
    return {
      articles: await this.content.articles({
        q: str(query.q),
        category: str(query.category),
        region: str(query.region),
        type: str(query.type),
      }),
    };
  }

  @ApiOperation({ summary: 'K2 · One published article by slug or KB ID' })
  @ApiOkResponse({ type: KbArticleDto })
  @ApiErrors(404)
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('knowledge-base/:slug')
  article(@Param('slug') slug: string) {
    return this.content.article(slug);
  }

  @ApiOperation({ summary: 'G1 · Published glossary terms (A–Z)' })
  @ApiOkResponse({ type: GlossaryListResponse })
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('glossary')
  async glossary() {
    return { terms: await this.content.glossary() };
  }

  @ApiOperation({ summary: 'G2 · One published glossary term' })
  @ApiOkResponse({ type: GlossaryTermDto })
  @ApiErrors(404)
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('glossary/:slug')
  term(@Param('slug') slug: string) {
    return this.content.term(slug);
  }

  @ApiOperation({ summary: 'T1 · Published Reporting Toolkit checklists' })
  @ApiOkResponse({ type: ToolkitListResponse })
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('toolkit')
  async toolkit() {
    return { resources: await this.content.toolkit() };
  }

  @ApiOperation({
    summary: 'T2 · Download a checklist PDF (302 redirect)',
    description:
      'Only `ready` PDFs. When signed in, the download is added to recent learning activity.',
  })
  @ApiFoundResponse({ description: 'Redirect to the PDF' })
  @ApiErrors(404)
  @OptionalAuth()
  @Redirect()
  @Get('toolkit/:id/download')
  async download(@Param('id') id: string, @MaybeAuth() auth?: AuthContext) {
    return {
      url: await this.content.toolkitDownload(id, auth?.userId),
      statusCode: HttpStatus.FOUND,
    };
  }

  @ApiOperation({ summary: 'S1 · Published testimonials (home page)' })
  @ApiOkResponse({ type: TestimonialListResponse })
  @Public()
  @Header('Cache-Control', CACHE)
  @Get('testimonials')
  async testimonials() {
    return { testimonials: await this.content.testimonials() };
  }

  @ApiOperation({ summary: 'S2 · Contact support (Support page form)' })
  @ApiCreatedResponse({ type: OkResponse })
  @ApiErrors(400, 429)
  @OptionalAuth()
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @Post('support/messages')
  contact(
    @Body() dto: SupportMessageDto,
    @Req() req: Request,
    @MaybeAuth() auth?: AuthContext,
  ) {
    return this.content.contact(dto, { userId: auth?.userId, ip: req.ip });
  }
}
